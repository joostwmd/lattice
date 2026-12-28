package lattice;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.semanticweb.owlapi.model.*;
import org.semanticweb.owlapi.reasoner.OWLReasoner;

// Extract named consequences from the already classified revision. Leave space
// for validation findings inside the subprocess output budget.
final class Inferences {
    private final ObjectMapper json;
    private final OWLOntology ontology;
    private final OWLReasoner reasoner;
    private final Set<OWLClass> impossible;
    private final OWLDataFactory factory;
    private int bytesLeft = 128 * 1024;
    private int entriesLeft = 512;
    private int queriesLeft = 4096;
    private final List<Map<String, String>> subclasses = new ArrayList<>();
    private final List<List<String>> equivalents = new ArrayList<>();
    private final List<List<String>> disjoint = new ArrayList<>();
    private final List<Map<String, String>> types = new ArrayList<>();
    private final List<List<String>> same = new ArrayList<>();
    private final List<Map<String, String>> data = new ArrayList<>();
    private final List<Map<String, String>> facts = new ArrayList<>();

    record Input(ObjectMapper json, OWLOntology ontology, OWLReasoner reasoner, Set<OWLClass> impossible) {}

    Inferences(Input input) {
        json = input.json();
        ontology = input.ontology();
        reasoner = input.reasoner();
        impossible = input.impossible();
        factory = ontology.getOWLOntologyManager().getOWLDataFactory();
    }

    Map<String, ?> collect() throws IOException {
        boolean complete = classes() && individuals();
        var result = new java.util.TreeMap<String, Object>();
        result.put("subclassEdges", subclasses);
        result.put("equivalentPairs", equivalents);
        result.put("disjointPairs", disjoint);
        result.put("individualTypes", types);
        result.put("objectAssertions", facts);
        if (!same.isEmpty()) result.put("sameIndividuals", same);
        if (!data.isEmpty()) result.put("dataAssertions", data);
        result.put("truncated", !complete);
        return result;
    }

    // Reason over the complete file. Spend the business projection budget only
    // on business types and their examples, excluding the design vocabulary.
    private boolean design(OWLEntity entity) {
        return entity.getIRI().toString().startsWith("urn:lattice:");
    }

    private boolean visible(OWLClass c) {
        return !c.isBuiltIn() && !impossible.contains(c) && !design(c);
    }

    private boolean designResource(OWLNamedIndividual individual) {
        return ontology.classAssertionAxioms(individual).anyMatch(a ->
            !a.getClassExpression().isAnonymous() && design(a.getClassExpression().asOWLClass()));
    }

    private boolean fits(Object item) throws IOException {
        return --entriesLeft >= 0 && (bytesLeft -= json.writeValueAsBytes(item).length + 1) >= 0;
    }

    private boolean classes() throws IOException {
        for (var child : ontology.classesInSignature().filter(this::visible).sorted().toList()) {
            if ((queriesLeft -= 3) < 0) return false;
            var iri = child.getIRI().toString();
            for (var parent : reasoner.getSuperClasses(child, false).entities().filter(this::visible).sorted().toList()) {
                if (ontology.containsAxiomIgnoreAnnotations(factory.getOWLSubClassOfAxiom(child, parent))) continue;
                var edge = Map.of("child", iri, "parent", parent.getIRI().toString());
                if (!fits(edge)) return false;
                subclasses.add(edge);
            }
            for (var other : reasoner.getEquivalentClasses(child).entities().filter(this::visible).sorted().toList()) {
                if (child.compareTo(other) >= 0 || ontology.equivalentClassesAxioms(child)
                    .anyMatch(a -> a.contains(other))) continue;
                var pair = List.of(iri, other.getIRI().toString());
                if (!fits(pair)) return false;
                equivalents.add(pair);
            }
            for (var other : reasoner.getDisjointClasses(child).entities().filter(this::visible).sorted().toList()) {
                if (child.compareTo(other) >= 0 || ontology.disjointClassesAxioms(child)
                    .anyMatch(a -> a.contains(other))) continue;
                var pair = List.of(iri, other.getIRI().toString());
                if (!fits(pair)) return false;
                disjoint.add(pair);
            }
        }
        return true;
    }

    private boolean individuals() throws IOException {
        var properties = ontology.objectPropertiesInSignature().filter(p -> !p.isBuiltIn() && !design(p)).sorted().toList();
        var attributes = ontology.dataPropertiesInSignature().filter(p -> !p.isBuiltIn()).sorted().toList();
        for (var individual : ontology.individualsInSignature().sorted().toList()) {
            if (designResource(individual)) continue;
            if (--queriesLeft < 0) return false;
            var subject = individual.getIRI().toString();
            for (var type : reasoner.getTypes(individual, false).entities().filter(this::visible).sorted().toList()) {
                if (ontology.containsAxiomIgnoreAnnotations(factory.getOWLClassAssertionAxiom(type, individual))) continue;
                var item = Map.of("individual", subject, "classIri", type.getIRI().toString());
                if (!fits(item)) return false;
                types.add(item);
            }
            if (--queriesLeft < 0) return false;
            for (var other : reasoner.getSameIndividuals(individual).entities().sorted().toList()) {
                if (individual.compareTo(other) >= 0 || ontology.sameIndividualAxioms(individual)
                    .anyMatch(a -> a.individuals().anyMatch(other::equals))) continue;
                var pair = List.of(subject, other.getIRI().toString());
                if (!fits(pair)) return false;
                same.add(pair);
            }
            for (var property : attributes) {
                if (--queriesLeft < 0) return false;
                for (var value : reasoner.getDataPropertyValues(individual, property).stream().sorted().toList()) {
                    if (value.hasLang() || ontology.containsAxiomIgnoreAnnotations(
                        factory.getOWLDataPropertyAssertionAxiom(property, individual, value))) continue;
                    var fact = Map.of("subject", subject, "propertyIri", property.getIRI().toString(),
                        "value", value.getLiteral(), "datatypeIri", value.getDatatype().getIRI().toString());
                    if (!fits(fact)) return false;
                    data.add(fact);
                }
            }
            for (var property : properties) {
                if (--queriesLeft < 0) return false;
                var values = reasoner.getObjectPropertyValues(individual, property).entities().sorted().toList();
                for (var value : values) {
                    if (ontology.containsAxiomIgnoreAnnotations(factory.getOWLObjectPropertyAssertionAxiom(property, individual, value))) continue;
                    var fact = Map.of("subject", subject, "propertyIri", property.getIRI().toString(),
                                      "object", value.getIRI().toString());
                    if (!fits(fact)) return false;
                    facts.add(fact);
                }
            }
        }
        return true;
    }
}
