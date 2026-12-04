export const DISCRETE_MATHS_SUBJECT = '1. Discrete Maths';

const chapter = (id, title, subtopics) => ({ id, title, subtopics });

export const DISCRETE_MATHS_TOPICS = [
  chapter('proof-techniques', 'Basic Proof Techniques', {
    induction: 'Mathematical induction',
    arguments: 'Direct proof, contradiction and counterexamples',
  }),
  chapter('propositional-logic', 'Propositional Logic', {
    connectives: 'Connectives, truth tables and Boolean evaluation',
    equivalence: 'Equivalence, implications and normal forms',
    validity: 'Tautology, contradiction and satisfiability',
    translation: 'Translating English statements',
    inference: 'Arguments and rules of inference',
  }),
  chapter('first-order-logic', 'First Order Logic', {
    translation: 'Predicates, quantifiers and English translation',
    equivalence: 'Scope, negation and equivalence',
    models: 'Interpretations, validity and satisfiability',
    inference: 'Logical consequence and arguments',
  }),
  chapter('set-theory', 'Set Theory', {
    sets: 'Set operations, identities and power sets',
    cardinality: 'Cardinality and countability',
    relations: 'Binary relations, inverses and composition',
    equivalence: 'Equivalence relations and partitions',
    closures: 'Reflexive, symmetric and transitive closures',
    orders: 'Partial orders, total orders and Hasse diagrams',
    lattices: 'Bounds, lattices and lattice properties',
  }),
  chapter('functions', 'Functions', {
    basics: 'Function definitions, domains and images',
    types: 'Injective, surjective and bijective functions',
    counting: 'Counting functions',
    composition: 'Composition and inverses',
  }),
  chapter('group-theory', 'Group Theory', {
    operations: 'Binary operations, semigroups and monoids',
    groups: 'Groups, abelian groups and Cayley tables',
    subgroups: 'Subgroups, cyclic groups and orders of elements',
    modular: 'Modular arithmetic and number theory',
  }),
  chapter('combinatorics', 'Combinatorics', {
    counting: 'Counting rules, permutations and combinations',
    distributions: 'Distributions, multisets and integer solutions',
    inclusion: 'Inclusion-exclusion and derangements',
    binomial: 'Binomial coefficients and summations',
    generating: 'Generating functions',
    recurrences: 'Recurrence relations',
    pigeonhole: 'Pigeonhole principle',
  }),
  chapter('graph-theory', 'Graph Theory', {
    degrees: 'Degree, adjacency and graph representation',
    structure: 'Graph families, complements and isomorphism',
    connectivity: 'Paths, cycles, connectivity and cuts',
    trees: 'Trees, forests and spanning trees',
    bipartite: 'Bipartite graphs and matchings',
    covers: 'Cliques, independent sets and vertex covers',
    coloring: 'Graph coloring',
    tours: 'Euler circuits and Hamiltonian cycles',
    planarity: 'Planarity and Euler’s formula',
  }),
  chapter('review', 'Questions to Classify', {
    unassigned: 'Unassigned questions',
  }),
];
