/** the files between the steps, for n instances. See Temp::file and Temp::heap in src/util.rs */
export const temp = n => ['plain', 'runs', 'steps', 'sorted', ...['tokens', 'codes'].flatMap(s => Array.from({ length: n }, (_, i) => s + i))];
