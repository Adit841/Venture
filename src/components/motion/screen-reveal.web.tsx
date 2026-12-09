import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { useRef, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

gsap.registerPlugin(useGSAP);

type ScreenRevealProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function ScreenReveal({ children, style }: ScreenRevealProps) {
  const ref = useRef<any>(null);

  useGSAP(() => {
    const node = ref.current as unknown as HTMLElement | null;
    if (!node) {
      return;
    }

    const targets = node.querySelectorAll('[data-reveal]');
    gsap.fromTo(
      targets.length > 0 ? targets : node,
      { autoAlpha: 0, y: 22 },
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.7,
        stagger: targets.length > 0 ? 0.08 : 0,
        ease: 'power3.out',
        clearProps: 'transform',
      }
    );
  }, []);

  return (
    <View ref={ref} style={style}>
      {children}
    </View>
  );
}
