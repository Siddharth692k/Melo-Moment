// The gallery and file pickers take a moment to appear. Tapping again meanwhile must not open
// a second one: expo-image-picker's own check lets every other tap through (a refused call
// clears its "open" flag), and expo-document-picker answers with an error.

let open = false;

/** Opens a system picker unless one is already open or opening; null when it is. */
export async function onePicker<T>(launch: () => Promise<T>): Promise<T | null> {
  if (open) return null;
  open = true;
  try {
    return await launch();
  } finally {
    open = false;
  }
}
