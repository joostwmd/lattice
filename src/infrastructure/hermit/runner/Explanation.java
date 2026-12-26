package lattice;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.semanticweb.HermiT.ReasonerFactory;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.model.*;

// One inclusion-minimal justification. Logical entailment is monotone, so a
// premise that was indispensable cannot become dispensable after more removals.
final class Explanation {
    private static final int MAX_CHECKS = 64;
    private final OWLOntology source;
    private int remaining = MAX_CHECKS;
    private int characters = 8192;

    Explanation(OWLOntology source) {
        this.source = source;
    }

    Map<String, Object> finding(Optional<String> classIri) {
        var result = new java.util.TreeMap<String, Object>();
        result.put("code", classIri.isPresent() ? "UNSATISFIABLE_CLASS" : "INCONSISTENT_ONTOLOGY");
        classIri.ifPresent(iri -> result.put("iri", iri));
        if (source.getLogicalAxiomCount() > remaining || source.anonymousIndividuals().findAny().isPresent()) return result;
        try {
            var premises = source.logicalAxioms().map(a -> (OWLAxiom) a.getAxiomWithoutAnnotations())
                .distinct().sorted(Comparator.comparing(Object::toString)).toList();
            var necessary = new ArrayList<>(premises);
            for (var axiom : premises) {
                remaining--;
                necessary.remove(axiom);
                if (!stillFails(new Trial(necessary, classIri))) necessary.add(axiom);
            }
            var axioms = necessary.stream().map(Object::toString).sorted().toList();
            if (!axioms.isEmpty() && axioms.stream().mapToInt(String::length).sum() <= characters) {
                result.put("axioms", axioms);
                characters -= axioms.stream().mapToInt(String::length).sum();
            }
        } catch (OWLOntologyCreationException | RuntimeException unavailable) {
            // Never manufacture a partial justification or discard the original finding.
            remaining = 0;
        }
        return result;
    }

    private record Trial(List<OWLAxiom> axioms, Optional<String> target) {}

    private boolean stillFails(Trial trial) throws OWLOntologyCreationException {
        var manager = OWLManager.createOWLOntologyManager();
        var subset = manager.createOntology(trial.axioms());
        var reasoner = new ReasonerFactory().createReasoner(subset);
        try {
            if (trial.target().isEmpty()) return !reasoner.isConsistent();
            var target = manager.getOWLDataFactory().getOWLClass(IRI.create(trial.target().get()));
            return subset.containsClassInSignature(target.getIRI()) && !reasoner.isSatisfiable(target);
        } finally {
            reasoner.dispose();
            manager.removeOntology(subset);
        }
    }
}
