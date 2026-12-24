/** Shown on admin pages while the visitor log can't be read. */
export function DatabaseDown() {
  return (
    <p className="form-error" role="alert">
      The visitor log&apos;s database can&apos;t be reached right now. Calls and chat keep working. Reload in a moment.
    </p>
  );
}
