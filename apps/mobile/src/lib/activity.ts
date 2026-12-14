// When the user last did something in the app, for auto-lock (open locked memories close
// after a few idle minutes). Touches anywhere in the app and unlocking count as activity.

let last = Date.now();

export function noteActivity(): void {
  last = Date.now();
}

export function idleMs(): number {
  return Date.now() - last;
}
