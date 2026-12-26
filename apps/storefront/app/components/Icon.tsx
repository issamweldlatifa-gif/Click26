import type { SVGProps } from "react";
import { GLYPHS, type GlyphName } from "../../lib/icons";
import { NAV_GLYPHS, type NavGlyphName } from "../../lib/nav-icons";

// NavIcon — عائلة واحدة للشريط والكروم، نفس عائلة تطبيق ZAYROVI
// (Ionicons outline: شبكة 512، سماكة 32 = 1.5 على شبكة 24، بلا تعبئة).
type NavProps = Omit<SVGProps<SVGSVGElement>, "name"> & {
  name: NavGlyphName;
  size?: number;
  title?: string;
};

export function NavIcon({ name, size = 28, title, ...rest }: NavProps) {
  const glyph = NAV_GLYPHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox={glyph.viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={glyph.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {glyph.paths.map((d, index) => (
        <path key={index} d={d} />
      ))}
    </svg>
  );
}

// Icon — العائلة الداخلية (112 أيقونة) على شبكة 24 لسماكة 1.5.
// تُستعمل في المحتوى، لا في الكروم.
type Props = Omit<SVGProps<SVGSVGElement>, "name"> & {
  name: GlyphName;
  size?: number;
  title?: string;
};

export function Icon({ name, size = 24, title, ...rest }: Props) {
  const glyph = GLYPHS[name];
  // المصدر يوسّم كل شكل بـ tag + attrs؛ النوع موسّع باش أي شكل جديد ما يكسرش البناء.
  const shapes = glyph.shapes as ReadonlyArray<{ tag: string; attrs: Record<string, string | number> }>;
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
      {shapes.map((shape, index) =>
        shape.tag === "circle" ? (
          <circle key={index} {...shape.attrs} />
        ) : (
          <path key={index} {...shape.attrs} />
        ),
      )}
    </svg>
  );
}
