// Strip development revision labels from shared addresses; preserve functional filters.
const url = new URL(location.href);
if (url.searchParams.has('revision')) {
  url.searchParams.delete('revision');
  history.replaceState(null, '', url);
}
