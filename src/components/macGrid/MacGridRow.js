/**
 * MacGrid 的一列。用 render function 寫：每列十幾格，捲動時要快；
 * 傳進來的 props 都是可以直接比較的值，沒變的列 Vue 會整列略過。
 */
import { defineComponent, h, ref, watch, onMounted } from 'vue';

// 儲存格內容是 DOM 元素（cellRenderer 回傳 HTMLElement）
const DomHost = defineComponent({
  name: 'MacGridDomHost',
  props: { el: { type: Object, required: true } },
  setup(props) {
    const host = ref(null);
    const mount = () => host.value?.replaceChildren(props.el);
    onMounted(mount);
    watch(() => props.el, mount, { flush: 'post' });
    return () => h('span', { ref: host, class: 'mg-html' });
  },
});

export default defineComponent({
  name: 'MacGridRow',
  props: {
    node: { type: Object, required: true },
    index: { type: Number, required: true },
    top: { type: Number, required: true },
    height: { type: Number, required: true },
    width: { type: Number, required: true },
    layout: { type: Object, required: true },
    center: { type: Array, required: true }, // 捲動區目前要畫的欄位
    version: { type: Number, default: 0 }, // 列資料版本
    tick: { type: Number, default: 0 }, // 整張表重讀
    sel: { type: String, default: '' }, // 「c0-c1-上緣-下緣」，多段以逗號分隔
    focusCol: { type: Number, default: -1 },
    ops: { type: Object, required: true },
  },
  setup(props) {
    const content = (col, node) => {
      const { ops } = props;
      if (col.kind === 'switch') {
        const on = ops.value(col, node) === true;
        return h('button', {
          type: 'button', role: 'switch', tabindex: -1, 'aria-checked': String(on), 'aria-label': col.label,
          class: ['mg-switch', { 'is-on': on }], disabled: !ops.editable(col, node),
        });
      }
      const renderer = col.def.cellRenderer;
      if (!renderer) return ops.text(col, node);
      const cached = ops.rendererParams(col, node, props.tick);
      if (typeof renderer !== 'function') return h(renderer, { params: cached.params });
      if (!('out' in cached)) cached.out = renderer(cached.params);
      const { out } = cached;
      if (out instanceof Element) return h(DomHost, { el: out });
      return h('span', { class: 'mg-html', innerHTML: String(out ?? '') });
    };

    const cell = (c, spans) => {
      const { node, ops } = props;
      const cls = ['mg-cell', `is-${c.col.kind}`, ...ops.cellClass(c.col, node)];
      if (c.ci === props.focusCol) cls.push('is-focus');
      for (const s of spans) {
        if (c.ci < s[0] || c.ci > s[1]) continue;
        cls.push('is-sel');
        if (c.ci === s[0]) cls.push('sel-l');
        if (c.ci === s[1]) cls.push('sel-r');
        if (s[2]) cls.push('sel-t');
        if (s[3]) cls.push('sel-b');
      }
      return h('div', {
        key: c.colId, class: cls, role: 'gridcell', 'data-col': c.colId,
        style: { left: `${c.x}px`, width: `${c.w}px` },
      }, [content(c.col, node)]);
    };

    return () => {
      const { layout, node, index } = props;
      const spans = props.sel ? props.sel.split(',').map(s => s.split('-').map(Number)) : [];
      const group = (cells, side, width) => h('div', { class: `mg-group is-${side}`, style: { width: `${width}px` } }, cells.map(c => cell(c, spans)));
      return h('div', {
        class: ['mg-row', { 'is-odd': index % 2 === 1 }], role: 'row', 'data-row': node.id, 'aria-rowindex': index + 2,
        style: { top: `${props.top}px`, height: `${props.height}px`, width: `${props.width}px` },
      }, [
        layout.left.length ? group(layout.left, 'left', layout.leftWidth) : null,
        group(props.center, 'center', layout.centerWidth),
        layout.right.length ? group(layout.right, 'right', layout.rightWidth) : null,
      ]);
    };
  },
});
