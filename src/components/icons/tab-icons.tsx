import type { ColorValue } from 'react-native';
import type { ReactNode } from 'react';
import Svg, { Path } from 'react-native-svg';

type TabIconProps = {
  color?: ColorValue;
  size?: number;
};

function TabSvg({ size = 22, children }: { size?: number; children: ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {children}
    </Svg>
  );
}

export function StatusTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path
        d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8L12 3.5Z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M8.5 12.5h7M12 9v7"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </TabSvg>
  );
}

export function QuestsTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path
        d="M6.5 4.5h8.2c1.3 0 2.3 1.1 2.3 2.3v0c0 1.3-1 2.3-2.3 2.3H6.5"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M6.5 4.5v15" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <Path
        d="M10.5 13.5 12 15l3.5-3.5"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </TabSvg>
  );
}

export function LogTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path
        d="M7 4.5h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </TabSvg>
  );
}

export function StatsTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path d="M5 19.5h14" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <Path
        d="M7.5 16.5v-4M12 16.5V8M16.5 16.5v-7"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </TabSvg>
  );
}

export function ShopTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path
        d="M7.2 9.5h9.6l-.7 8.2a1.8 1.8 0 0 1-1.8 1.6H9.7a1.8 1.8 0 0 1-1.8-1.6L7.2 9.5Z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M9.2 9.5V8.2a2.8 2.8 0 0 1 5.6 0v1.3"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </TabSvg>
  );
}

export function AdminTabIcon({ color = '#E8F4FF', size = 22 }: TabIconProps) {
  return (
    <TabSvg size={size}>
      <Path
        d="M12 3.8 18.5 6.4v4.4c0 4.1-2.7 7.7-6.5 9.1-3.8-1.4-6.5-5-6.5-9.1V6.4L12 3.8Z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M12 11.2v.1M12 13.8v2.2"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </TabSvg>
  );
}

export const TAB_ICONS = {
  status: StatusTabIcon,
  quests: QuestsTabIcon,
  log: LogTabIcon,
  stats: StatsTabIcon,
  shop: ShopTabIcon,
  admin: AdminTabIcon,
} as const;
