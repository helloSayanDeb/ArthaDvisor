'use client';

import { forwardRef } from 'react';
import type { IconComponent, IconProps, IconWeight } from 'reicon-react';

export type { IconComponent, IconProps, IconWeight };

export interface ReiconProps extends IconProps {
  /** Tree-shaken icon component imported from `reicon-react` (e.g. `Search3`). */
  icon: IconComponent;
}

export const Reicon = forwardRef<SVGSVGElement, ReiconProps>(function Reicon(
  {
    icon: Icon,
    size = 20,
    weight = 'Outline',
    color = 'currentColor',
    className,
    'aria-hidden': ariaHidden,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    ...rest
  },
  ref,
) {
  const hasAccessibleName = Boolean(ariaLabel || ariaLabelledBy);
  const resolvedAriaHidden =
    ariaHidden !== undefined ? ariaHidden : hasAccessibleName ? undefined : true;

  return (
    <Icon
      ref={ref}
      size={size}
      weight={weight}
      color={color}
      className={className}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-hidden={resolvedAriaHidden}
      role={hasAccessibleName && !rest.role ? 'img' : rest.role}
      {...rest}
    />
  );
});
