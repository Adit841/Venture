import { useWindowDimensions } from 'react-native';

export function useResponsive() {
  const { width, height } = useWindowDimensions();

  const isPhone = width < 480;
  const isCompact = width < 640;
  const isTablet = width >= 480 && width < 900;
  const isDesktop = width >= 900;

  const contentPaddingX = isPhone ? 14 : isCompact ? 18 : 24;
  const contentPaddingTop = isPhone ? 12 : 16;
  const sectionGap = isPhone ? 12 : 16;

  return {
    width,
    height,
    isPhone,
    isCompact,
    isTablet,
    isDesktop,
    contentPaddingX,
    contentPaddingTop,
    sectionGap,
  };
}
