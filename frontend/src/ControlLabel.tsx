export function ControlLabel({ children }: { children: string }) {
  const hasDescenders = /[gjpqy_]/u.test(children)
  return <span className="control-label" data-descenders={hasDescenders ? '' : undefined}>{children}</span>
}
