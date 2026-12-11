// Minimal single-colour logo shapes on a 1024 grid, shared by the exploration scripts.

// Each option is one solid shape on a 1024 grid (holes are cut with a mask), like a silhouette.
// glyph(color, id): color can be a paint like url(#gradient).
export const options = {
  // A circle that is both a setting sun and a record: stripes for the sunset, a spindle hole.
  a: {
    label: 'A. Sunset record',
    glyph: (c, id) => `
      <mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
        <rect width="1024" height="1024" fill="#000"/>
        <circle cx="512" cy="512" r="320" fill="#fff"/>
        <circle cx="512" cy="512" r="26" fill="#000"/>
        <rect x="150" y="590" width="724" height="22" fill="#000"/>
        <rect x="150" y="670" width="724" height="32" fill="#000"/>
        <rect x="150" y="760" width="724" height="44" fill="#000"/>
      </mask>
      <rect width="1024" height="1024" fill="${c}" mask="url(#${id})"/>`,
  },
  // A photo with a record sliding out, reduced to two silhouettes.
  b: {
    label: 'B. Photo and record',
    glyph: (c, id) => `
      <mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
        <rect width="1024" height="1024" fill="#000"/>
        <circle cx="632" cy="512" r="232" fill="#fff"/>
        <rect x="166" y="306" width="436" height="436" rx="56" fill="#000"/>
        <circle cx="632" cy="512" r="22" fill="#000"/>
        <rect x="190" y="330" width="388" height="388" rx="38" fill="#fff"/>
      </mask>
      <rect width="1024" height="1024" fill="${c}" mask="url(#${id})"/>`,
  },
  // A lowercase "m" drawn as rolling hills, with the sun above: Melo Moment as one line.
  c: {
    label: 'C. Hills and sun "m"',
    glyph: (c) => `
      <path d="M232 760 V500 A110 110 0 0 1 452 500 V760 M452 500 A110 110 0 0 1 672 500 V760"
            fill="none" stroke="${c}" stroke-width="96" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="806" cy="318" r="70" fill="${c}"/>`,
  },
};

