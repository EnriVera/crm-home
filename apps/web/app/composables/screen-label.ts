/**
 * The label of a screen, from the name of its route.
 *
 * `app/router/routes.ts` names every screen (`tasks`, `tasks-config`) and
 * the navigation labels live under `nav.*` with the camelCase of that name,
 * so a screen added to the table gets its label from the messages without a
 * second list anywhere. The same key names the screen in the topbar and in
 * the palette.
 */
export function screenLabelKey(routeName: string): string {
  const camel = routeName.replace(/-([a-z])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
  return `nav.${camel}`;
}
