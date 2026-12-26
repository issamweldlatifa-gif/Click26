import type { SVGProps } from "react";
import { GLYPHS, type GlyphName } from "../../lib/icons";

// أيقونة واحدة لكل الاستعمالات: شبكة 24، سماكة 1.5، لون الوالد، بلا تعبئة.
// الأيقونات التي تنعكس في RTL موسومة `mirrorRtl` في المصدر وتنعكس بالـ CSS فقط.
type Props = Omit<SVGProps<SVGSVGElement>, "name"> & {
  name: GlyphName;
  size?: number;
  title?: string;
};

export function Icon({ name, size = 24, title, ...rest }: Props) {
  const glyph = GLYPHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      className={glyph.mirrorRtl ? "icon icon--mirrored" : "icon"}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {glyph.shapes.map((shape, index) =>
        shape.tag === "circle" ? (
          <circle key={index} {...shape.attrs} />
        ) : shape.tag === "rect" ? (
          <rect key={index} {...shape.attrs} />
        ) : shape.tag === "line" ? (
          <line key={index} {...shape.attrs} />
        ) : (
          <path key={index} {...shape.attrs} />
        ),
      )}
    </svg>
  );
}
