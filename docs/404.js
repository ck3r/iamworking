// Short links: iamwork.ing/dnd opens the app as iamwork.ing/?s=dnd, which checks the word itself.
// Anything that looks like a file or a folder gets the plain "not found" page.
{
  const word = /^\/([^/.]{1,200})\/?$/.exec(location.pathname);
  if (word) {
    const rest = location.search.slice(1);
    location.replace('/?s=' + word[1] + (rest ? '&' + rest : ''));
  }
}
