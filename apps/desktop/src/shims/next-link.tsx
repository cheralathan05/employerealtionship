import React from 'react';
import { useRouter } from './next-navigation';

type LinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string;
  replace?: boolean;
};

export default function Link({ href, replace, onClick, children, ...props }: LinkProps) {
  const router = useRouter();
  const isExternal = /^https?:\/\//i.test(href) || href.startsWith('mailto:') || href.startsWith('tekzow://');

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || isExternal || props.target === '_blank') return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (replace) {
      router.replace(href);
    } else {
      router.push(href);
    }
  };

  return (
    <a href={href} onClick={handleClick} {...props}>
      {children}
    </a>
  );
}
