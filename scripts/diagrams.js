(function () {
  'use strict';
  var loading;
  function frameDiagram(graph) {
    var svg = graph.querySelector('svg');
    var box = svg?.viewBox.baseVal;
    if (!box?.width) return;
    graph.style.setProperty('--diagram-min-width', Math.round(box.width * 0.85) + 'px');
    graph.tabIndex = 0;
    graph.setAttribute('role', 'region');
    graph.setAttribute('aria-label', '技术图表');
    var start = graph.querySelector('g.node');
    if (start) {
      var lastPosition = 0;
      var observer = new ResizeObserver(function () {
        if (!graph.isConnected) { observer.disconnect(); return; }
        // A wider viewport clamps scrollLeft. Only preserve deliberate panning.
        var expected = Math.min(lastPosition, graph.scrollWidth - graph.clientWidth);
        if (!graph.contains(start) || Math.abs(graph.scrollLeft - expected) > 1) return;
        var node = start.getBoundingClientRect();
        graph.scrollLeft += node.left + node.width / 2 - graph.getBoundingClientRect().left - graph.clientWidth / 2;
        lastPosition = graph.scrollLeft;
      });
      observer.observe(graph);
    }
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-button diagram-expand';
    button.title = '查看完整图表';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = HowtoUI.icon('zoom-in');
    graph.after(button);
    button.addEventListener('click', function () {
      var modal = document.createElement('dialog');
      modal.className = 'image-viewer diagram-viewer';
      modal.setAttribute('aria-label', '图表预览');
      modal.innerHTML = '<div class="image-viewer-toolbar"><button class="icon-button" type="button"></button><button class="icon-button" type="button" data-close-dialog aria-label="关闭图表预览" title="关闭图表预览">'+HowtoUI.icon('x')+'</button></div><div class="image-viewport mermaid" tabindex="0" role="region" aria-label="图表预览区域"></div>';
      var toggle = modal.querySelector('button');
      var viewport = modal.querySelector('.image-viewport');
      viewport.style.setProperty('--diagram-width', box.width + 'px');
      var offset = graph.scrollLeft;
      // Move, rather than clone, the SVG so marker IDs remain unique.
      graph.style.height = graph.offsetHeight + 'px';
      viewport.append(svg);
      document.body.append(modal);
      function setSize(original) {
        modal.dataset.original = String(original);
        toggle.innerHTML = HowtoUI.icon(original ? 'zoom-out' : 'zoom-in');
        toggle.title = original ? '适应窗口' : '原始尺寸';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-pressed', String(original));
        viewport.scrollTo(0,0);
      }
      setSize(false);
      toggle.onclick = function () { setSize(modal.dataset.original !== 'true'); };
      modal.onclose = function () {
        graph.append(svg);
        graph.style.height = '';
        graph.scrollLeft = offset;
        modal.remove();
        if (button.isConnected) button.focus({preventScroll:true});
        window.removeEventListener('hashchange', close);
      };
      function close() { modal.close(); }
      window.addEventListener('hashchange', close);
      modal.showModal();
    });
  }
  function load() {
    if (!loading) loading = new Promise(function (resolve, reject) {
      var script = document.createElement('script'); script.src = '/vendor/mermaid.min.js';
      script.onload = function () { mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',fontFamily:'Inter, Noto Sans SC, sans-serif'}); resolve(); };
      script.onerror = function () { script.remove(); loading = null; reject(new Error('diagram load')); };
      document.head.append(script);
    });
    return loading;
  }
  function mount(section) {
    var diagrams = [];
    section.querySelectorAll('pre[data-lang="mermaid"]').forEach(function (pre) {
      var source = pre.querySelector('code').textContent;
      var wrapper = document.createElement('figure'); wrapper.className = 'diagram';
      var graph = document.createElement('div'); graph.className = 'mermaid'; graph.textContent = source;
      var details = document.createElement('details'); details.className = 'diagram-source';
      var summary = document.createElement('summary'); summary.textContent = '图表源代码';
      var code = document.createElement('pre'); code.textContent = source; details.append(summary, code);
      wrapper.append(graph, details); pre.replaceWith(wrapper); diagrams.push(graph);
    });
    if (!diagrams.length) return;
    function render() {
      return load().then(function () {
        var live = diagrams.filter(function (node) { return node.isConnected; });
        if (!live.length) return;
        return mermaid.run({nodes:live}).then(function () {
          live.forEach(frameDiagram);
        });
      }).catch(function () {
        diagrams.forEach(function (graph) {
          if (!graph.isConnected) return;
          graph.replaceChildren();
          var button = document.createElement('button'); button.type = 'button'; button.className = 'button button-secondary'; button.textContent = '重试加载图表';
          button.onclick = function () { graph.textContent = graph.parentElement.querySelector('.diagram-source pre').textContent; graph.removeAttribute('data-processed'); render(); };
          graph.append(button); graph.parentElement.querySelector('details').open = true;
        });
      });
    }
    return render();
  }
  window.HowtoDiagrams = {mount:mount};
})();
