import { decorative } from './decorative';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'plus'
  | 'settings'
  | 'back'
  | 'close'
  | 'play'
  | 'pause'
  | 'photo'
  | 'video'
  | 'music'
  | 'trash'
  | 'check'
  | 'folder'
  | 'folderPlus'
  | 'edit'
  | 'chevron'
  | 'mic'
  | 'heart'
  | 'heartFilled'
  | 'lock'
  | 'unlock'
  | 'expand'
  | 'share'
  | 'fingerprint'
  | 'sound'
  | 'crop'
  | 'rotate'
  | 'flip'
  | 'reset'
  | 'filter'
  | 'text'
  | 'emoji'
  | 'dropper'
  | 'pin'
  | 'muted'
  | 'alert'
  | 'download'
  | 'arrowDown'
  | 'search'
  | 'record'
  | 'dots'
  | 'instagram';

interface Props {
  name: IconName;
  size?: number;
  color: string;
}

/** A small set of line icons on a 24 grid, 2px strokes, round ends. */
export function Icon({ name, size = 24, color }: Props) {
  const stroke = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...decorative}>
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...stroke} />}
      {name === 'instagram' && (
        <>
          <Rect x={3.5} y={3.5} width={17} height={17} rx={5} {...stroke} />
          <Circle cx={12} cy={12} r={4} {...stroke} />
          <Path d="M17.2 6.8v.01" {...stroke} />
        </>
      )}
      {name === 'dots' && <Path d="M5.5 12v.01M12 12v.01M18.5 12v.01" {...stroke} strokeWidth={3} />}
      {name === 'back' && <Path d="M15 5l-7 7 7 7" {...stroke} />}
      {name === 'close' && <Path d="M6 6l12 12M18 6L6 18" {...stroke} />}
      {name === 'download' && <Path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14" {...stroke} />}
      {name === 'arrowDown' && <Path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" {...stroke} />}
      {name === 'search' && (
        <>
          <Circle cx={10.5} cy={10.5} r={6} {...stroke} />
          <Path d="M15 15l5 5" {...stroke} />
        </>
      )}
      {name === 'record' && (
        <>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Circle cx={12} cy={12} r={1.5} {...stroke} />
          <Path d="M7 12a5 5 0 0 1 5-5M17 12a5 5 0 0 1-5 5" {...stroke} />
        </>
      )}
      {name === 'alert' && <Path d="M12 5v8.5M12 18.5v.01" {...stroke} strokeWidth={2.6} />}
      {name === 'check' && <Path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} />}
      {name === 'play' && <Path d="M8 5.5v13l10.5-6.5z" fill={color} stroke={color} strokeWidth={1.5} strokeLinejoin="round" />}
      {name === 'pause' && (
        <>
          <Rect x={6.5} y={5} width={4} height={14} rx={1.2} fill={color} />
          <Rect x={13.5} y={5} width={4} height={14} rx={1.2} fill={color} />
        </>
      )}
      {name === 'photo' && (
        <>
          <Rect x={3.5} y={4.5} width={17} height={15} rx={3} {...stroke} />
          <Circle cx={9} cy={10} r={1.8} {...stroke} />
          <Path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" {...stroke} />
        </>
      )}
      {name === 'music' && (
        <>
          <Path d="M9 17.5V6l10-2v11" {...stroke} />
          <Circle cx={6.5} cy={17.5} r={2.5} {...stroke} />
          <Circle cx={16.5} cy={15} r={2.5} {...stroke} />
        </>
      )}
      {name === 'folder' && <Path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" {...stroke} />}
      {name === 'folderPlus' && (
        <>
          <Path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" {...stroke} />
          <Path d="M12 11v5M9.5 13.5h5" {...stroke} />
        </>
      )}
      {name === 'edit' && <Path d="M4.5 19.5l1-4L15.5 5.5l3 3-10 10zM13.5 7.5l3 3" {...stroke} />}
      {name === 'mic' && (
        <>
          <Rect x={9} y={3.5} width={6} height={11} rx={3} {...stroke} />
          <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" {...stroke} />
        </>
      )}
      {(name === 'heart' || name === 'heartFilled') && (
        <Path
          d="M12 19.5s-7.5-4.4-7.5-10A4.25 4.25 0 0 1 12 7a4.25 4.25 0 0 1 7.5 2.5c0 5.6-7.5 10-7.5 10z"
          {...stroke}
          fill={name === 'heartFilled' ? color : 'none'}
        />
      )}
      {(name === 'lock' || name === 'unlock') && (
        <>
          <Rect x={5} y={10.5} width={14} height={10} rx={2.5} {...stroke} />
          <Path d={name === 'lock' ? 'M8 10.5V7.5a4 4 0 0 1 8 0v3' : 'M8 10.5V7.5a4 4 0 0 1 7.6-1.7'} {...stroke} />
          <Path d="M12 14.5v2" {...stroke} />
        </>
      )}
      {name === 'expand' && <Path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" {...stroke} />}
      {name === 'share' && (
        <>
          <Path d="M12 15V4M8 7.5L12 3.5l4 4" {...stroke} />
          <Path d="M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" {...stroke} />
        </>
      )}
      {name === 'fingerprint' && (
        <Path
          d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2"
          {...stroke}
        />
      )}
      {name === 'video' && (
        <>
          <Rect x={3} y={6.5} width={12} height={11} rx={2.5} {...stroke} />
          <Path d="M15 11l5.5-3v8L15 13z" {...stroke} />
        </>
      )}
      {name === 'sound' && (
        <>
          <Path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" {...stroke} />
          <Path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" {...stroke} />
        </>
      )}
      {name === 'crop' && <Path d="M7 3v12.5a1.5 1.5 0 0 0 1.5 1.5H21M3 7h12.5A1.5 1.5 0 0 1 17 8.5V21" {...stroke} />}
      {name === 'rotate' && (
        <>
          <Rect x={4.5} y={9.5} width={10} height={10} rx={1.5} {...stroke} />
          <Path d="M19.5 13A8 8 0 0 0 11.5 5H9M11.5 2.5L9 5l2.5 2.5" {...stroke} />
        </>
      )}
      {name === 'flip' && <Path d="M12 3v18M9 6.5L3.5 17.5H9zM15 6.5l5.5 11H15z" {...stroke} />}
      {name === 'filter' && (
        <>
          <Circle cx={9} cy={9.5} r={5} {...stroke} />
          <Circle cx={15} cy={9.5} r={5} {...stroke} />
          <Circle cx={12} cy={14.5} r={5} {...stroke} />
        </>
      )}
      {name === 'text' && <Path d="M4 18.5L8.5 6l4.5 12.5M5.6 14h5.8M15.5 11.5h4.5M17.75 9v9.5" {...stroke} />}
      {name === 'emoji' && (
        <>
          <Circle cx={12} cy={12} r={8.5} {...stroke} />
          <Path d="M8.5 14a4 4 0 0 0 7 0M9.5 9.75v.5M14.5 9.75v.5" {...stroke} />
        </>
      )}
      {name === 'dropper' && <Path d="M14.5 5.5l4 4M13 7l4 4-8.5 8.5H4.5v-4zM16.5 3.5a2.1 2.1 0 0 1 3 3l-1.5 1.5-3-3z" {...stroke} />}
      {name === 'pin' && (
        <>
          <Path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" {...stroke} />
          <Circle cx={12} cy={10} r={2.3} {...stroke} />
        </>
      )}
      {name === 'muted' && (
        <>
          <Path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" {...stroke} />
          <Path d="M16 9.5l5 5M21 9.5l-5 5" {...stroke} />
        </>
      )}
      {name === 'reset' && <Path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4h4" {...stroke} />}
      {name === 'chevron' && <Path d="M9.5 6l6 6-6 6" {...stroke} />}
      {name === 'trash' && <Path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 11v5M13.5 11v5" {...stroke} />}
      {name === 'settings' && (
        <>
          {/* A gear (the old rays looked like a sun, i.e. a theme switch). */}
          <Path
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
            {...stroke}
          />
          <Circle cx={12} cy={12} r={3} {...stroke} />
        </>
      )}
    </Svg>
  );
}
