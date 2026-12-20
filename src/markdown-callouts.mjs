// Split the first line before inline parsing, so titles and prose each get
// normal Markdown handling, including links, formatting and footnotes.
export function callouts(md) {
  md.core.ruler.before('inline', 'obsidian-callouts', state => {
    const { tokens, Token } = state;
    for (let i = 0; i < tokens.length; i++) {
      const quote = tokens[i];
      if (quote.type !== 'blockquote_open' || tokens[i + 1]?.type !== 'paragraph_open') continue;
      const inline = tokens[i + 2];
      const [line, ...rest] = inline.content.split('\n');
      const match = /^\[!([\w-]+)(?:\|([^\]]*))?\]([+-]?)(?:[ \t]+(.*))?$/.exec(line);
      if (!match) continue;
      const [, type, metadata = '', fold, title = ''] = match;
      quote.attrSet('data-callout', type.toLowerCase());
      quote.attrSet('data-callout-fold', fold);
      quote.attrSet('data-callout-metadata', metadata);
      inline.content = title.trim();
      if (rest.length) {
        const body = new Token('inline', '', 0);
        body.content = rest.join('\n');
        body.children = [];
        tokens.splice(i + 4, 0, new Token('paragraph_open', 'p', 1), body, new Token('paragraph_close', 'p', -1));
      }
    }
  });
}
