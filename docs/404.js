// Short links: iamwork.ing/dnd opens the app as iamwork.ing/?s=dnd, which checks the word itself.
// The pages made by tools/make-status-pages.mjs use this too, as well as any address without a page.
// Anything that looks like a file or a folder gets the plain "not found" page.
{
  const word = /^\/([^/.]{1,200})\/?$/.exec(location.pathname);
  if (word) {
    const rest = location.search.slice(1);
    location.replace('/?s=' + word[1] + (rest ? '&' + rest : ''));
  }
}
