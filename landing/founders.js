/* Portrait interaction uses user-supplied positional labels, not face recognition. */
(() => {
  'use strict';
  const portrait = document.getElementById('founders-portrait');
  if (!portrait) return;
  const buttons = [...portrait.querySelectorAll('[data-founder]')];
  let hovered = null;
  let focused = null;
  let pinned = null;
  const isKeyboardFocus = button => button.matches(':focus-visible');
  function render() {
    portrait.dataset.active = hovered ?? focused ?? pinned ?? '';
    buttons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.founder === pinned));
    });
  }
  function clearPinned() {
    pinned = null;
    render();
  }
  buttons.forEach(button => {
    const index = button.dataset.founder;
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      hovered = index;
      render();
    });
    button.addEventListener('pointerleave', () => {
      if (hovered === index) hovered = null;
      render();
    });
    button.addEventListener('focus', () => {
      if (isKeyboardFocus(button)) focused = index;
      render();
    });
    button.addEventListener('blur', () => {
      if (focused === index) focused = null;
      render();
    });
    button.addEventListener('click', () => {
      pinned = pinned === index ? null : index;
      render();
    });
  });
  portrait.addEventListener('pointerleave', () => {
    hovered = null;
    render();
  });
  document.addEventListener('pointerdown', event => {
    if (!portrait.contains(event.target)) {
      hovered = null;
      focused = null;
      clearPinned();
    }
  });
  portrait.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      hovered = null;
      focused = null;
      clearPinned();
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const current = buttons.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    buttons[(current + direction + buttons.length) % buttons.length].focus();
  });
  render();
})();
