/* Letter-by-letter hover for headings and navigation labels.
   Preserve existing inline markup, text, heading IDs, line breaks and accessible names.
   No splitting is performed on touch-only or reduced-motion devices. */
(() => {
  'use strict';
  const media=window.matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  const selector='h1,h2,h3,h4,h5,h6,#navlinks a:not(.mobilebook)';
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
  const graphemes=text=>segmenter?Array.from(segmenter.segment(text),x=>x.segment):Array.from(text);
  function enhance(el){
    if(!media.matches||el.hasAttribute('data-heading-pop')||el.querySelector('.heading-pop-letter'))return;
    if(el.querySelector('input,button,select,textarea,[contenteditable]'))return;
    const clone=el.cloneNode(true);
    clone.querySelectorAll('br').forEach(br=>br.replaceWith(' '));
    const label=(clone.textContent||'').replace(/\s+/g,' ').trim();
    if(!label)return;
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,{
      acceptNode(node){
        if(!node.nodeValue||!node.nodeValue.trim()||node.parentElement?.closest('svg,script,style,[aria-hidden="true"]'))return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    if(!nodes.length)return;
    nodes.forEach(node=>{
      const fragment=document.createDocumentFragment();
      for(const part of node.nodeValue.split(/(\s+)/u)){
        if(!part)continue;
        if(/^\s+$/u.test(part)){fragment.append(document.createTextNode(part));continue;}
        const word=document.createElement('span');word.className='heading-pop-word';
        for(const char of graphemes(part)){
          const letter=document.createElement('span');letter.className='heading-pop-letter';
          const glyph=document.createElement('span');glyph.className='heading-pop-glyph';
          glyph.textContent=char;letter.append(glyph);word.append(letter);
        }
        fragment.append(word);
      }
      node.replaceWith(fragment);
    });
    if(!el.hasAttribute('aria-label')&&!el.hasAttribute('aria-labelledby'))el.setAttribute('aria-label',label);
    el.setAttribute('data-heading-pop','');
  }
  function scan(root){if(root instanceof Element&&root.matches(selector))enhance(root);root.querySelectorAll(selector).forEach(enhance);}
  scan(document);
  // The questionnaire creates review subheadings dynamically.
  const review=document.getElementById('fit-review-list');
  if(review&&'MutationObserver' in window){
    new MutationObserver(records=>{
      if(!media.matches)return;
      for(const record of records)for(const node of record.addedNodes)if(node instanceof Element)scan(node);
    }).observe(review,{childList:true,subtree:true});
  }
  const refresh=()=>{if(media.matches)scan(document);};
  if(media.addEventListener)media.addEventListener('change',refresh);else if(media.addListener)media.addListener(refresh);
})();
