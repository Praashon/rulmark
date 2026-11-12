import { z } from 'zod';

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex value like #D4941E');

export const SwatchIdSchema = z.enum([
  'amber',
  'sage',
  'rose',
  'slate',
  'sand',
  'mint',
]);

export type SwatchId = z.infer<typeof SwatchIdSchema>;

export interface EditorialSwatch {
  id: SwatchId;
  name: string;
  defaultLabel: string;
  dotHex: string;
  lightRgba: string;
  darkRgba: string;
}

export const EDITORIAL_SWATCHES: readonly EditorialSwatch[] = [
  {
    id: 'amber',
    name: 'Warm Amber',
    defaultLabel: 'Key Idea',
    dotHex: '#D4941E',
    lightRgba: 'rgba(212, 148, 30, 0.34)',
    darkRgba: 'rgba(212, 148, 30, 0.42)',
  },
  {
    id: 'sage',
    name: 'Sage',
    defaultLabel: 'Definition',
    dotHex: '#4F8A5B',
    lightRgba: 'rgba(79, 138, 91, 0.34)',
    darkRgba: 'rgba(79, 138, 91, 0.42)',
  },
  {
    id: 'rose',
    name: 'Terracotta Rose',
    defaultLabel: 'Claim',
    dotHex: '#C85A53',
    lightRgba: 'rgba(200, 90, 83, 0.34)',
    darkRgba: 'rgba(200, 90, 83, 0.42)',
  },
  {
    id: 'slate',
    name: 'Slate Blue',
    defaultLabel: 'Reference',
    dotHex: '#3B74A8',
    lightRgba: 'rgba(59, 116, 168, 0.34)',
    darkRgba: 'rgba(59, 116, 168, 0.42)',
  },
  {
    id: 'sand',
    name: 'Ochre Sand',
    defaultLabel: 'Quote',
    dotHex: '#A8794A',
    lightRgba: 'rgba(168, 121, 74, 0.34)',
    darkRgba: 'rgba(168, 121, 74, 0.42)',
  },
  {
    id: 'mint',
    name: 'Seafoam Mint',
    defaultLabel: 'Question',
    dotHex: '#368F82',
    lightRgba: 'rgba(54, 143, 130, 0.34)',
    darkRgba: 'rgba(54, 143, 130, 0.42)',
  },
] as const;

export const CustomSwatchSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(40),
  hex: HexColorSchema,
  defaultLabel: z.string().min(1).max(40).optional(),
});

export type CustomSwatch = z.infer<typeof CustomSwatchSchema>;

export function getEditorialSwatch(id: SwatchId): EditorialSwatch {
  const found = EDITORIAL_SWATCHES.find((swatch) => swatch.id === id);
  return found ?? EDITORIAL_SWATCHES[0]!;
}
