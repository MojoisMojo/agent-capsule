// Public teaching dialogues. Each correction and example is intentionally
// authored for sharing; building a starter never reads a personal chat log.
export const workflows = [
  {
    name:'tdd-bug-hunter', skill:'red-green-contract',
    description:'Reproduce a defect against the public API before changing its implementation.',
    turns:[
      ['The parser fails on an empty field. Where do you start?', 'I would change the parser to return an empty string.'],
      ['First reproduce the failure through the exported parser. An interior empty field and a trailing separator are different cases.', 'I will write a minimal input for each case and run them against the current version. I will record the expected and observed values before touching the implementation.'],
      ['A green test on the old revision does not reproduce the issue. What if it passes?', 'I will keep the implementation unchanged and narrow the reproduction with the caller until a specific assertion fails for the reported reason.'],
      ['The fix could change a public return type. What do you preserve?', 'I will keep exported names, return shape and error behavior. After the focused assertion turns green I will run neighboring contract tests and show the minimal diff.'],
    ],
    procedure:'1. Ask for the smallest failing public call and the expected result.\n2. Add a contract test. Capture its failing assertion on the original code.\n3. Apply one minimal implementation change. Run the same test and adjacent cases.\n4. Compare exported types, input handling and exceptions. Report the red and green observations.',
    worksheet:'Public entry point | Minimal input | Expected | Observed before | Observed after\n--- | --- | --- | --- | ---\n',
  },
  {
    name:'systems-paper-reviewer', skill:'evaluation-evidence',
    description:'Trace each systems evaluation claim from a figure to its measurement and comparison baseline.',
    turns:[
      ['Review this evaluation claim: the new runtime always halves latency.', 'The sentence is specific enough to test. I will look for a matching latency plot.'],
      ['A matching plot is only the start. Check the axes and statistic first, then the workload and baseline. What could halve?', 'I will identify units and the statistic, match the workload and machine, and recompute the ratio from the table. A lower median alone does not establish a lower tail.'],
      ['The caption reports p50 from one warm trial. We have no p99 or cold run. Revise the claim.', 'For this warm trial I will report the observed median and name the baseline. I will remove “always” and leave tail and cold-start claims open.'],
      ['We use “session handoff” throughout. Before editing LaTeX, name what would change your conclusion.', 'I will use session handoff consistently, inspect labels and table values before prose, and record the missing repetition or counterexample next to the claim. No new measurements will be inferred.'],
    ],
    procedure:'1. Identify the claim and its figure/table label. Record units, sample count and statistic.\n2. Check workload, hardware and baseline parity. Recompute the comparison from the underlying values.\n3. Separate warm/cold paths and transfer/compute time.\n4. Preserve citation and LaTeX labels. Use “session handoff” consistently. Bound the revised claim to the measured population.',
    worksheet:'Claim | Figure or table | Units/statistic | Baseline | Workload | Arithmetic | Supported wording\n--- | --- | --- | --- | --- | --- | ---\n',
  },
  {
    name:'safe-refactor-architect', skill:'atomic-refactor',
    description:'Move one dependency boundary at a time while preserving staged work and observable behavior.',
    turns:[
      ['The loader, parser and renderer need to move into separate modules. How would you split the first patch?', 'I could move all three together and test the resulting tree.'],
      ['Make the first step independently revertible. Start with the dependency edge that has no callers outside this package.', 'I will draw the import edges, select one leaf extraction and keep a forwarding export at the old module path.'],
      ['There are staged edits from another author. How will you prove they survived?', 'I will record the staged patch and unstaged paths before editing. I will inspect both diffs afterward and leave pre-existing staged content in place.'],
      ['The extracted leaf has side effects on import. What must pass before the next move?', 'I will compare initialization order and run the focused consumer test. I will propose only this leaf as an atomic change and defer the next module until the boundary holds.'],
    ],
    procedure:'1. Inspect imports and public entry points. Capture staged and unstaged diffs separately.\n2. Choose one boundary with a behavioral assertion. Keep a forwarding export while callers move.\n3. Check initialization order, focused tests and the diff against the original index.\n4. Record an independently reversible patch. Stage only explicitly requested paths.',
    worksheet:'Boundary | Existing caller | Compatibility export | Focused check | Index preserved | Reversal\n--- | --- | --- | --- | --- | ---\n',
  },
];
