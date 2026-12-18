// 单个窗口只有一个正文编辑器。复用节点切换笔记时调用 reset()。
window.bindRichText = function bindRichText(root, { change, notify, addImage }) {
  root.richEvents?.abort();
  const events = root.richEvents = new AbortController();
  const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal });
  const doc = root.ownerDocument;
  let saved, generation = 0, editing = false, query = '', cursor = 0;

  function remember() {
    const selection = doc.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (root.contains(range.commonAncestorContainer)) saved = range.cloneRange();
  }
  listen(doc, 'selectionchange', remember);
  listen(root, 'blur', remember);

  function restore(range) {
    root.focus({ preventScroll: true });
    const selection = doc.getSelection();
    if (!range || !root.contains(range.commonAncestorContainer)) {
      range = doc.createRange();
      range.selectNodeContents(root);
      range.collapse(false);
    }
    selection.removeAllRanges();
    selection.addRange(range);
    remember();
  }

  function current() {
    let node = saved?.startContainer;
    // 空白正文首次创建列表时，Chromium 光标可能仍位于根节点的第 0 位。
    if (node === root) node = root.childNodes[saved.startOffset] || root;
    return node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  }
  function active(cmd) {
    remember();
    const el = current();
    if (!el) return false;
    if (cmd === 'checklist') return !!el.closest('ul.checklist');
    if (cmd === 'insertUnorderedList') return !!el.closest('ul:not(.checklist)');
    if (cmd === 'p') return !el.closest('h2,h3,blockquote,li');
    if (['h2', 'h3', 'blockquote'].includes(cmd)) return !!el.closest(cmd);
    return doc.queryCommandState(cmd);
  }

  // 使用 Chromium 原生命令，使输入、格式和图片插入共用正文撤销历史。
  function execute(cmd, value, range) {
    if (!root.isContentEditable) return;
    if (!range) remember();
    restore(range || saved);
    editing = true;
    try {
      const list = current()?.closest('ul');
      if (cmd === 'checklist' && !list?.classList.contains('checklist')) {
        if (!list && !doc.execCommand('insertUnorderedList')) return;
        remember();
        current()?.closest('ul')?.classList.add('checklist');
      } else if (cmd === 'insertUnorderedList' && list?.classList.contains('checklist')) {
        list.classList.remove('checklist');
        list.querySelectorAll('.done').forEach(item => item.classList.remove('done'));
      } else if (['p', 'h2', 'h3', 'blockquote'].includes(cmd)) {
        if (!doc.execCommand('formatBlock', false, cmd)) return;
      } else {
        if (!doc.execCommand(cmd === 'checklist' ? 'insertUnorderedList' : cmd, false, value)) return;
      }
      remember();
    } finally {
      editing = false;
    }
    change();
  }

  function format(cmd) {
    if (['bold', 'italic', 'underline', 'strikeThrough', 'insertOrderedList', 'insertUnorderedList',
      'undo', 'redo', 'removeFormat', 'p', 'h2', 'h3', 'blockquote', 'checklist'].includes(cmd)) execute(cmd);
  }

  listen(root, 'input', event => {
    if (editing) return;
    remember();
    if (event.inputType === 'insertParagraph') {
      current()?.closest('ul.checklist > li')?.classList.remove('done');
    }
    change();
  });
  listen(root, 'click', event => {
    const item = event.target.closest('ul.checklist > li');
    if (!item || !root.isContentEditable) return;
    const x = event.clientX - item.getBoundingClientRect().left;
    if (x < 0 || x > 22) return;
    item.classList.toggle('done');
    change();
  });

  async function image(file, range) {
    if (!file || !root.isContentEditable) return;
    if (!/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type)) {
      return notify('请选择 PNG、JPG、WebP、GIF、BMP 或 AVIF 图片');
    }
    const ticket = generation;
    remember();
    const caret = range || saved?.cloneRange();
    const reader = new FileReader();
    const preview = new Image();
    try {
      preview.src = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await preview.decode();
    } catch {
      if (ticket === generation) notify('无法读取图片，请换一张重试');
      return;
    }
    if (ticket === generation && !events.signal.aborted) execute('insertImage', addImage ? addImage(file,preview.src) : preview.src, caret);
  }
  listen(root, 'paste', event => {
    event.preventDefault();
    const data = event.clipboardData;
    if (data.files.length) return image(data.files[0]);
    const text = data.getData('text/plain');
    if (text) execute('insertText', text);
  });
  listen(root, 'dragover', event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = root.isContentEditable && event.dataTransfer.types.includes('Files') ? 'copy' : 'none';
  });
  listen(root, 'drop', event => {
    event.preventDefault();
    const range = doc.caretRangeFromPoint(event.clientX, event.clientY);
    image(event.dataTransfer.files[0], range);
  });

  function clearFind() {
    query = '';
    cursor = 0;
    CSS.highlights.delete('note-hits');
    CSS.highlights.delete('note-current');
  }

  // 同一段内允许匹配跨加粗、斜体等行内节点的文字，不改写正文及其光标。
  function find(text, step = 0) {
    if (text !== query) clearFind();
    if (!text) return { index: 0, total: 0 };
    query = text;
    const pattern = new RegExp(RegExp.escape(text), 'giu');
    const hits = [];
    let block, line = '', parts = [];
    function flush() {
      for (const { index, 0: match } of line.matchAll(pattern)) {
        const end = index + match.length;
        const a = parts.findLast(part => part.offset <= index);
        const b = parts.findLast(part => part.offset < end);
        const range = doc.createRange();
        range.setStart(a.node, index - a.offset);
        range.setEnd(b.node, end - b.offset);
        hits.push(range);
      }
      line = '';
      parts = [];
    }
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.matches('br,img')) flush();
        continue;
      }
      const parent = node.parentElement.closest('p,h2,h3,li,div,blockquote');
      if (block !== parent) flush();
      block = parent;
      parts.push({ node, offset: line.length });
      line += node.data;
    }
    flush();
    if (!hits.length) {
      clearFind();
      return { index: 0, total: 0 };
    }
    cursor = (cursor + step + hits.length) % hits.length;
    CSS.highlights.set('note-hits', new Highlight(...hits));
    CSS.highlights.set('note-current', new Highlight(hits[cursor]));
    hits[cursor].startContainer.parentElement.scrollIntoView({ block: 'nearest' });
    return { index: cursor + 1, total: hits.length };
  }
  function reset() {
    generation++;
    // innerHTML 本身不会清除 Chromium 原生撤销栈，重新挂载同一节点隔离不同笔记。
    root.replaceWith(root);
    saved = null;
    clearFind();
  }
  return { format, active, image, find, clearFind, reset };
};
