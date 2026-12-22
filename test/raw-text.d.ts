// The showcase imports the agent skill as text (`...SKILL.md?raw`, a Vite feature). apps/web gets this from
// vite/client; the root program, which type-checks the catalogue test that reaches the same module, needs it here.
declare module "*?raw" {
  const text: string;
  export default text;
}
