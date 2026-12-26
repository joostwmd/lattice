package lattice;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.eclipse.rdf4j.model.Literal;
import org.eclipse.rdf4j.model.Value;
import org.eclipse.rdf4j.rio.RDFFormat;
import org.eclipse.rdf4j.rio.RDFParseException;
import org.eclipse.rdf4j.rio.Rio;
import org.semanticweb.HermiT.ReasonerFactory;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.formats.RioTurtleDocumentFormatFactory;
import org.semanticweb.owlapi.model.IRI;
import org.semanticweb.owlapi.model.OWLOntologyLoaderConfiguration;
import org.semanticweb.owlapi.profiles.OWL2DLProfile;
import org.semanticweb.owlapi.rio.RioMemoryTripleSource;
import org.semanticweb.owlapi.rio.RioParserImpl;
import org.semanticweb.owlapi.vocab.OWL2Datatype;

public final class ValidatorMain {
    private static final ObjectMapper JSON = new ObjectMapper()
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final int MAX_DOCUMENT_BYTES = 1024 * 1024;
    private static final int MAX_REQUEST_BYTES = 6 * MAX_DOCUMENT_BYTES + 128;
    private static final String IMPORTS = "http://www.w3.org/2002/07/owl#imports";

    public static void main(String[] args) throws Exception {
        byte[] bytes = System.in.readNBytes(MAX_REQUEST_BYTES + 1);
        if (bytes.length > MAX_REQUEST_BYTES) throw new IllegalArgumentException("Request too large");
        var request = JSON.readTree(bytes);
        if (!request.isObject() || request.size() != 3 || !request.path("protocolVersion").isInt()
            || request.path("protocolVersion").intValue() != 1
            || !"validate".equals(request.path("operation").textValue()) || !request.path("turtle").isTextual())
            throw new IllegalArgumentException("Invalid validation request");
        String turtle = request.get("turtle").textValue();
        if (turtle.getBytes(StandardCharsets.UTF_8).length > MAX_DOCUMENT_BYTES)
            throw new IllegalArgumentException("Document too large");
        var response = JSON.createObjectNode().put("protocolVersion", 1);
        try {
            response.put("outcome", "completed").set("report", JSON.valueToTree(validate(turtle)));
        } catch (Rejected input) {
            response.put("outcome", "rejected").put("code", input.getMessage());
        } catch (RDFParseException malformed) {
            response.put("outcome", "rejected").put("code", "INVALID_TURTLE");
        }
        JSON.writeValue(System.out, response);
    }

    private static final class Rejected extends Exception {
        Rejected(String code) { super(code); }
    }

    private static boolean isRuleTerm(Value term) {
        return term instanceof org.eclipse.rdf4j.model.IRI iri
            && (iri.getNamespace().equals("http://www.w3.org/2003/11/swrl#")
                || iri.getNamespace().equals("http://www.w3.org/2003/11/swrlb#"));
    }

    private static Map<String, ?> validate(String document) throws Exception {
        // Parse Turtle without a document URL. OWLAPI only sees checked, in-memory RDF.
        var graph = Rio.parse(new StringReader(document.startsWith("\uFEFF") ? document.substring(1) : document),
                              "", RDFFormat.TURTLE);
        for (var statement : graph) {
            if (IMPORTS.equals(statement.getPredicate().stringValue())) throw new Rejected("IMPORTS_DISABLED");
            if (isRuleTerm(statement.getPredicate()) || isRuleTerm(statement.getObject()))
                throw new Rejected("UNSUPPORTED_MODEL");
            if (statement.getObject() instanceof Literal literal
                && !OWL2Datatype.isBuiltIn(IRI.create(literal.getDatatype().stringValue())))
                throw new Rejected("UNSUPPORTED_MODEL");
        }
        var manager = OWLManager.createOWLOntologyManager();
        manager.getIRIMappers().set(List.of(iri -> {
            throw new IllegalStateException("External ontology resolution is disabled");
        }));
        var ontology = manager.createOntology();
        var format = new RioParserImpl(new RioTurtleDocumentFormatFactory()).parse(
            new RioMemoryTripleSource(graph), ontology, new OWLOntologyLoaderConfiguration());
        var metadata = format.getOntologyLoaderMetaData().orElseThrow();
        if (metadata.getUnparsedTriples().findAny().isPresent()) throw new Rejected("UNSUPPORTED_MODEL");
        var profile = new OWL2DLProfile().checkOntology(ontology);
        if (!profile.isInProfile()) {
            var findings = profile.getViolations().stream().map(v -> v.getClass().getSimpleName())
                .distinct().sorted().map(rule -> Map.of("code", "PROFILE_VIOLATION", "rule", rule)).toList();
            return Map.of("profile", "failed", "consistency", "not-run", "classSatisfiability", "not-run",
                          "findings", findings);
        }

        var explanation = new Explanation(ontology);
        var reasoner = new ReasonerFactory().createReasoner(ontology);
        try {
            if (!reasoner.isConsistent()) return Map.of(
                "profile", "passed", "consistency", "failed", "classSatisfiability", "not-run",
                "findings", List.of(explanation.finding(java.util.Optional.empty())));
            var unsatisfiable = reasoner.getUnsatisfiableClasses().getEntitiesMinusBottom();
            var impossible = unsatisfiable.stream()
                .map(c -> c.getIRI().toString()).sorted().toList();
            var inferences = new Inferences(new Inferences.Input(JSON, ontology, reasoner, unsatisfiable)).collect();
            return Map.of("profile", "passed", "consistency", "passed",
                          "classSatisfiability", impossible.isEmpty() ? "passed" : "failed",
                          "unsatisfiableClasses", impossible, "inferences", inferences,
                          "findings", impossible.stream().map(iri -> explanation.finding(java.util.Optional.of(iri))).toList());
        } finally {
            reasoner.dispose();
        }
    }
}
