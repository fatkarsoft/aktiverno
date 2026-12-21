import Svg, { Path } from 'react-native-svg';
import { whatsApp } from '@/lib/brand-icons';

/** WhatsApp mark (simple-icons) in its brand green, labelling "send with WhatsApp"; decorative. */
export function WhatsAppIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path d={whatsApp.path} fill={whatsApp.hex} />
    </Svg>
  );
}
