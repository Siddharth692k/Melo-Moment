import { Platform } from 'react-native';

/** Props that hide a purely decorative graphic from screen readers, per platform. */
export const decorative =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const);
