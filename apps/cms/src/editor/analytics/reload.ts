/** Loads the page again from the server; a module of its own so the view's tests can watch for it. */
export function reloadPage(): void {
  window.location.reload();
}
