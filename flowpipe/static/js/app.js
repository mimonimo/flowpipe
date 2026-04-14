/**
 * FlowPipe — Visual AI Workflow Builder
 * Node Editor Canvas + Execution Engine
 */

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// ─── State ───

const state = {
    nodes: [],
    edges: [],
    selectedNodeId: null,
    workflowId: null,
    draggingNode: null,
    dragOffsetX: 0,
    dragOffsetY: 0,
    connecting: null,  // {nodeId, port, portType, isOutput}
    tempWire: null,
    mouseX: 0,
    mouseY: 0,
    results: {},
    ws: null,
    running: false,
    nodeCounter: 0,
    settings: {},
    canvasOffset: { x: 0, y: 0 },
};

// ─── Node Definitions ───

const NODE_DEFS = {
    'text-input':      { icon: '📝', label: 'Text Input',      inputs: [],                outputs: ['out'],           color: 'io' },
    'output':          { icon: '📤', label: 'Output',           inputs: ['in'],             outputs: ['out'],           color: 'io' },
    'logger':          { icon: '📋', label: 'Logger',           inputs: ['in'],             outputs: ['out'],           color: 'io' },
    'llm-openai':      { icon: '🤖', label: 'OpenAI',          inputs: ['prompt'],          outputs: ['out'],           color: 'llm' },
    'llm-claude':      { icon: '🟠', label: 'Claude',          inputs: ['prompt'],          outputs: ['out'],           color: 'llm' },
    'llm-ollama':      { icon: '🦙', label: 'Ollama',          inputs: ['prompt'],          outputs: ['out'],           color: 'llm' },
    'prompt-template': { icon: '✏️', label: 'Prompt Template', inputs: ['input'],           outputs: ['out'],           color: 'llm' },
    'json-parser':     { icon: '{ }', label: 'JSON Parser',    inputs: ['in'],             outputs: ['out'],           color: 'transform' },
    'text-split':      { icon: '✂', label: 'Text Split',       inputs: ['in'],             outputs: ['out'],           color: 'transform' },
    'regex':           { icon: '🔍', label: 'Regex',           inputs: ['in'],             outputs: ['out'],           color: 'transform' },
    'template':        { icon: '📄', label: 'Template',        inputs: ['in'],             outputs: ['out'],           color: 'transform' },
    'merge':           { icon: '🔗', label: 'Merge',           inputs: ['in1','in2','in3'], outputs: ['out'],           color: 'transform' },
    'if-else':         { icon: '🔀', label: 'If / Else',       inputs: ['in'],             outputs: ['true','false'],  color: 'logic' },
    'delay':           { icon: '⏱', label: 'Delay',            inputs: ['in'],             outputs: ['out'],           color: 'logic' },
    'http-request':    { icon: '🌐', label: 'HTTP Request',    inputs: ['body'],            outputs: ['out','status'],  color: 'integration' },
    'javascript':      { icon: '⚡', label: 'JavaScript',      inputs: ['in'],             outputs: ['out'],           color: 'integration' },
};

// ─── Init ───

document.addEventListener('DOMContentLoaded', () => {
    loadSettings();
    setupCanvasEvents();
    setupPaletteDrag();
    setupKeyboard();
});

// ─── Settings ───

function loadSettings() {
    try {
        state.settings = JSON.parse(localStorage.getItem('flowpipe_settings') || '{}');
        if (state.settings.openai_api_key) $('#setting-openai-key').value = state.settings.openai_api_key;
        if (state.settings.anthropic_api_key) $('#setting-anthropic-key').value = state.settings.anthropic_api_key;
        if (state.settings.ollama_url) $('#setting-ollama-url').value = state.settings.ollama_url;
    } catch (e) {}
}

function saveSettings() {
    state.settings = {
        openai_api_key: $('#setting-openai-key').value,
        anthropic_api_key: $('#setting-anthropic-key').value,
        ollama_url: $('#setting-ollama-url').value || 'http://localhost:11434',
    };
    localStorage.setItem('flowpipe_settings', JSON.stringify(state.settings));
    $('#settings-modal').classList.remove('visible');
}

function openSettingsModal() {
    if (state.settings.openai_api_key) $('#setting-openai-key').value = state.settings.openai_api_key;
    if (state.settings.anthropic_api_key) $('#setting-anthropic-key').value = state.settings.anthropic_api_key;
    $('#settings-modal').classList.add('visible');
}

// ─── Palette Drag ───

function setupPaletteDrag() {
    $$('.palette-node').forEach(el => {
        el.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('node-type', el.dataset.type);
        });
    });

    const canvasWrap = $('#canvas-wrap');
    canvasWrap.addEventListener('dragover', (e) => e.preventDefault());
    canvasWrap.addEventListener('drop', (e) => {
        e.preventDefault();
        const type = e.dataTransfer.getData('node-type');
        if (!type) return;
        const rect = canvasWrap.getBoundingClientRect();
        const x = e.clientX - rect.left - 100;
        const y = e.clientY - rect.top - 20;
        addNode(type, x, y);
    });
}

// ─── Node Management ───

function addNode(type, x, y, config = {}) {
    const def = NODE_DEFS[type];
    if (!def) return null;

    const id = config.id || `n${++state.nodeCounter}`;
    const node = {
        id,
        type,
        x: x || 100,
        y: y || 100,
        config: {
            label: config.label || def.label,
            ...config,
        },
    };

    state.nodes.push(node);
    renderNode(node);
    redrawWires();
    selectNode(id);
    return node;
}

function removeNode(id) {
    state.edges = state.edges.filter(e => e.from !== id && e.to !== id);
    state.nodes = state.nodes.filter(n => n.id !== id);
    const el = $(`#node-${id}`);
    if (el) el.remove();
    if (state.selectedNodeId === id) {
        state.selectedNodeId = null;
        $('#right-panel').classList.add('hidden');
    }
    redrawWires();
}

function selectNode(id) {
    state.selectedNodeId = id;
    $$('.node').forEach(n => n.classList.toggle('selected', n.id === `node-${id}`));

    const node = state.nodes.find(n => n.id === id);
    if (node) {
        $('#right-panel').classList.remove('hidden');
        renderNodeConfig(node);
        renderNodeOutput(node);
    }
}

// ─── Render Node ───

function renderNode(node) {
    const def = NODE_DEFS[node.type];
    const el = document.createElement('div');
    el.id = `node-${node.id}`;
    el.className = 'node';
    el.dataset.type = node.type;
    el.dataset.nodeId = node.id;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;

    const inputPorts = def.inputs.map(p =>
        `<div class="port port-left" data-port="${p}" data-node="${node.id}" data-dir="in">
            <span class="port-dot" id="port-${node.id}-in-${p}"></span>
            <span>${p}</span>
        </div>`
    ).join('');

    const outputPorts = def.outputs.map(p =>
        `<div class="port port-right" data-port="${p}" data-node="${node.id}" data-dir="out">
            <span>${p}</span>
            <span class="port-dot" id="port-${node.id}-out-${p}"></span>
        </div>`
    ).join('');

    const previewText = getNodePreview(node);

    el.innerHTML = `
        <div class="node-header">
            <span class="node-icon">${def.icon}</span>
            <span class="node-title">${esc(node.config.label || def.label)}</span>
            <span class="node-delete" onclick="event.stopPropagation(); removeNode('${node.id}')">✕</span>
        </div>
        <div class="node-body">
            <div class="node-preview">${esc(previewText)}</div>
        </div>
        <div class="node-ports">
            <div class="port-group">${inputPorts}</div>
            <div class="port-group">${outputPorts}</div>
        </div>`;

    // Node drag
    el.addEventListener('mousedown', (e) => {
        if (e.target.closest('.port') || e.target.closest('.node-delete')) return;
        state.draggingNode = node.id;
        state.dragOffsetX = e.clientX - node.x;
        state.dragOffsetY = e.clientY - node.y;
        selectNode(node.id);
        e.preventDefault();
    });

    // Port connections
    el.querySelectorAll('.port').forEach(portEl => {
        portEl.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            const nodeId = portEl.dataset.node;
            const port = portEl.dataset.port;
            const dir = portEl.dataset.dir;
            state.connecting = { nodeId, port, isOutput: dir === 'out' };
            e.preventDefault();
        });

        portEl.addEventListener('mouseup', (e) => {
            if (!state.connecting) return;
            const nodeId = portEl.dataset.node;
            const port = portEl.dataset.port;
            const dir = portEl.dataset.dir;

            if (state.connecting.nodeId !== nodeId && state.connecting.isOutput !== (dir === 'out')) {
                const from = state.connecting.isOutput ? state.connecting.nodeId : nodeId;
                const fromPort = state.connecting.isOutput ? state.connecting.port : port;
                const to = state.connecting.isOutput ? nodeId : state.connecting.nodeId;
                const toPort = state.connecting.isOutput ? port : state.connecting.port;

                // Remove existing edge to this input port
                state.edges = state.edges.filter(e => !(e.to === to && e.toPort === toPort));

                state.edges.push({ from, fromPort, to, toPort });
                redrawWires();
            }

            state.connecting = null;
            removeTempWire();
        });
    });

    $('#canvas').appendChild(el);
}

function getNodePreview(node) {
    const c = node.config;
    switch (node.type) {
        case 'text-input': return c.value ? c.value.substring(0, 60) : '(empty)';
        case 'prompt-template': return c.template ? c.template.substring(0, 60) : '(empty template)';
        case 'llm-openai': return c.model || 'gpt-4o-mini';
        case 'llm-claude': return c.model || 'claude-sonnet-4-20250514';
        case 'llm-ollama': return c.model || 'llama3';
        case 'http-request': return `${c.method || 'GET'} ${(c.url || '').substring(0, 40)}`;
        case 'json-parser': return c.path || '(root)';
        case 'regex': return c.pattern || '(no pattern)';
        case 'delay': return `${c.ms || 1000}ms`;
        case 'merge': return `separator: ${(c.separator || '\\n---\\n').substring(0, 20)}`;
        default: return '';
    }
}

function updateNodeElement(node) {
    const el = $(`#node-${node.id}`);
    if (!el) return;
    const title = el.querySelector('.node-title');
    const preview = el.querySelector('.node-preview');
    if (title) title.textContent = node.config.label || NODE_DEFS[node.type]?.label || '';
    if (preview) preview.textContent = getNodePreview(node);
}

// ─── Wire Rendering ───

function redrawWires() {
    const svg = $('#wires-svg');
    // Keep temp wire if exists
    const tempWire = svg.querySelector('.wire-temp');
    svg.innerHTML = '';
    if (tempWire) svg.appendChild(tempWire);

    state.edges.forEach(edge => {
        const fromEl = $(`#port-${edge.from}-out-${edge.fromPort}`);
        const toEl = $(`#port-${edge.to}-in-${edge.toPort}`);
        if (!fromEl || !toEl) return;

        const fromRect = fromEl.getBoundingClientRect();
        const toRect = toEl.getBoundingClientRect();
        const canvasRect = $('#canvas-wrap').getBoundingClientRect();

        const x1 = fromRect.left + fromRect.width / 2 - canvasRect.left;
        const y1 = fromRect.top + fromRect.height / 2 - canvasRect.top;
        const x2 = toRect.left + toRect.width / 2 - canvasRect.left;
        const y2 = toRect.top + toRect.height / 2 - canvasRect.top;

        const dx = Math.abs(x2 - x1) * 0.5;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`);
        path.setAttribute('class', 'wire');
        svg.insertBefore(path, svg.firstChild);

        // Mark connected ports
        fromEl.classList.add('connected');
        toEl.classList.add('connected');
    });
}

function drawTempWire(x1, y1, x2, y2) {
    const svg = $('#wires-svg');
    let path = svg.querySelector('.wire-temp');
    if (!path) {
        path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('class', 'wire-temp');
        svg.appendChild(path);
    }
    const dx = Math.abs(x2 - x1) * 0.5;
    path.setAttribute('d', `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`);
}

function removeTempWire() {
    const path = $('#wires-svg .wire-temp');
    if (path) path.remove();
}

// ─── Canvas Events ───

function setupCanvasEvents() {
    const canvasWrap = $('#canvas-wrap');

    canvasWrap.addEventListener('mousemove', (e) => {
        const rect = canvasWrap.getBoundingClientRect();
        state.mouseX = e.clientX - rect.left;
        state.mouseY = e.clientY - rect.top;

        // Node dragging
        if (state.draggingNode) {
            const node = state.nodes.find(n => n.id === state.draggingNode);
            if (node) {
                node.x = e.clientX - state.dragOffsetX;
                node.y = e.clientY - state.dragOffsetY;
                const el = $(`#node-${node.id}`);
                if (el) {
                    el.style.left = `${node.x}px`;
                    el.style.top = `${node.y}px`;
                }
                redrawWires();
            }
        }

        // Wire connecting
        if (state.connecting) {
            const portId = `port-${state.connecting.nodeId}-${state.connecting.isOutput ? 'out' : 'in'}-${state.connecting.port}`;
            const portEl = $(`#${portId}`);
            if (portEl) {
                const portRect = portEl.getBoundingClientRect();
                const px = portRect.left + portRect.width / 2 - rect.left;
                const py = portRect.top + portRect.height / 2 - rect.top;
                if (state.connecting.isOutput) {
                    drawTempWire(px, py, state.mouseX, state.mouseY);
                } else {
                    drawTempWire(state.mouseX, state.mouseY, px, py);
                }
            }
        }
    });

    document.addEventListener('mouseup', () => {
        state.draggingNode = null;
        if (state.connecting) {
            state.connecting = null;
            removeTempWire();
        }
    });

    canvasWrap.addEventListener('click', (e) => {
        if (e.target === canvasWrap || e.target === $('#canvas') || e.target === $('#wires-svg')) {
            state.selectedNodeId = null;
            $$('.node').forEach(n => n.classList.remove('selected'));
            $('#right-panel').classList.add('hidden');
        }
    });
}

// ─── Node Config Panel ───

function renderNodeConfig(node) {
    const def = NODE_DEFS[node.type];
    const form = $('#node-config-form');
    let html = `<div class="config-field">
        <label>Label</label>
        <input type="text" value="${esc(node.config.label || '')}" onchange="updateConfig('${node.id}', 'label', this.value)">
    </div>`;

    switch (node.type) {
        case 'text-input':
            html += configTextarea(node, 'value', 'Text Value', node.config.value || '');
            break;
        case 'prompt-template':
            html += configTextarea(node, 'template', 'Template (use {{input}})', node.config.template || '');
            break;
        case 'llm-openai':
            html += configSelect(node, 'model', 'Model', ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'], node.config.model || 'gpt-4o-mini');
            html += configTextarea(node, 'system', 'System Prompt', node.config.system || 'You are a helpful assistant.');
            html += configInput(node, 'max_tokens', 'Max Tokens', node.config.max_tokens || '2048', 'number');
            html += configInput(node, 'temperature', 'Temperature', node.config.temperature || '0.7', 'number');
            break;
        case 'llm-claude':
            html += configSelect(node, 'model', 'Model', ['claude-opus-4-20250514', 'claude-sonnet-4-20250514', 'claude-haiku-4-5-20251001'], node.config.model || 'claude-sonnet-4-20250514');
            html += configTextarea(node, 'system', 'System Prompt', node.config.system || 'You are a helpful assistant.');
            html += configInput(node, 'max_tokens', 'Max Tokens', node.config.max_tokens || '2048', 'number');
            break;
        case 'llm-ollama':
            html += configInput(node, 'model', 'Model Name', node.config.model || 'llama3');
            html += configInput(node, 'base_url', 'Ollama URL', node.config.base_url || 'http://localhost:11434');
            break;
        case 'http-request':
            html += configSelect(node, 'method', 'Method', ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], node.config.method || 'GET');
            html += configInput(node, 'url', 'URL', node.config.url || '');
            break;
        case 'json-parser':
            html += configInput(node, 'path', 'JSON Path (dot notation)', node.config.path || '');
            break;
        case 'text-split':
            html += configInput(node, 'delimiter', 'Delimiter', node.config.delimiter || '\\n');
            break;
        case 'regex':
            html += configInput(node, 'pattern', 'Regex Pattern', node.config.pattern || '');
            break;
        case 'template':
            html += configTextarea(node, 'template', 'Template', node.config.template || '');
            break;
        case 'merge':
            html += configInput(node, 'separator', 'Separator', node.config.separator || '\\n---\\n');
            break;
        case 'if-else':
            html += configSelect(node, 'condition', 'Condition', ['truthy', 'empty', 'contains'], node.config.condition || 'truthy');
            html += configInput(node, 'value', 'Compare Value', node.config.value || '');
            break;
        case 'delay':
            html += configInput(node, 'ms', 'Delay (ms)', node.config.ms || '1000', 'number');
            break;
    }

    form.innerHTML = html;
}

function configInput(node, key, label, value, type = 'text') {
    return `<div class="config-field">
        <label>${esc(label)}</label>
        <input type="${type}" value="${esc(String(value))}" onchange="updateConfig('${node.id}', '${key}', this.value)">
    </div>`;
}

function configTextarea(node, key, label, value) {
    return `<div class="config-field">
        <label>${esc(label)}</label>
        <textarea onchange="updateConfig('${node.id}', '${key}', this.value)">${esc(String(value))}</textarea>
    </div>`;
}

function configSelect(node, key, label, options, current) {
    const opts = options.map(o => `<option value="${o}" ${o === current ? 'selected' : ''}>${o}</option>`).join('');
    return `<div class="config-field">
        <label>${esc(label)}</label>
        <select onchange="updateConfig('${node.id}', '${key}', this.value)">${opts}</select>
    </div>`;
}

function updateConfig(nodeId, key, value) {
    const node = state.nodes.find(n => n.id === nodeId);
    if (node) {
        node.config[key] = value;
        updateNodeElement(node);
    }
}

function renderNodeOutput(node) {
    const output = state.results[node.id];
    if (output) {
        $('#node-output').textContent = JSON.stringify(output, null, 2);
    } else {
        $('#node-output').textContent = '(not yet executed)';
    }
}

function switchPanelTab(tab) {
    $$('.panel-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    $$('.panel-content').forEach(c => c.classList.toggle('active', c.id === `panel-${tab}`));
}

// ─── Workflow Execution ───

async function runWorkflow() {
    if (state.running) return;
    state.running = true;
    state.results = {};

    // Reset all node states
    $$('.node').forEach(n => n.classList.remove('running', 'done', 'error'));

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/execute`);
    state.ws = ws;

    ws.onopen = () => {
        ws.send(JSON.stringify({
            type: 'execute',
            nodes: state.nodes.map(n => ({
                id: n.id,
                type: n.type,
                config: n.config,
            })),
            edges: state.edges,
            settings: state.settings,
        }));
    };

    ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);

        if (msg.type === 'node-start') {
            const el = $(`#node-${msg.nodeId}`);
            if (el) {
                el.classList.add('running');
                el.classList.remove('done', 'error');
            }
        } else if (msg.type === 'node-done') {
            const el = $(`#node-${msg.nodeId}`);
            if (el) {
                el.classList.remove('running');
                el.classList.add('done');
            }
            state.results[msg.nodeId] = msg.result;
            // Update output panel if this node is selected
            if (state.selectedNodeId === msg.nodeId) {
                renderNodeOutput(state.nodes.find(n => n.id === msg.nodeId));
            }
            // Update output node body
            if (msg.result?.display) {
                const preview = el?.querySelector('.node-preview');
                if (preview) preview.textContent = String(msg.result.display).substring(0, 60);
            }
        } else if (msg.type === 'node-error') {
            const el = $(`#node-${msg.nodeId}`);
            if (el) {
                el.classList.remove('running');
                el.classList.add('error');
            }
            state.results[msg.nodeId] = { error: msg.error };
        } else if (msg.type === 'workflow-done') {
            state.running = false;
            ws.close();
        }
    };

    ws.onerror = () => {
        state.running = false;
    };

    ws.onclose = () => {
        state.running = false;
        state.ws = null;
    };
}

function stopWorkflow() {
    if (state.ws) {
        state.ws.close();
        state.ws = null;
    }
    state.running = false;
    $$('.node').forEach(n => n.classList.remove('running'));
}

// ─── Save / Load ───

async function saveWorkflow() {
    const name = $('#workflow-name').value || 'Untitled';
    const data = {
        id: state.workflowId,
        name,
        nodes: state.nodes,
        edges: state.edges,
    };

    const resp = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    const result = await resp.json();
    if (result.ok) {
        state.workflowId = result.id;
    }
}

async function openLoadModal() {
    const workflows = await (await fetch('/api/workflows')).json();
    const list = $('#workflows-list');

    if (workflows.length === 0) {
        list.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 20px;">No saved workflows</p>';
    } else {
        list.innerHTML = workflows.map(w => `
            <div class="workflow-card" onclick="loadWorkflow('${w.id}')">
                <div class="workflow-card-info">
                    <h4>${esc(w.name)}</h4>
                    <p>${w.node_count} nodes</p>
                </div>
                <button class="btn-delete" onclick="event.stopPropagation(); deleteWorkflow('${w.id}')">&times;</button>
            </div>
        `).join('');
    }

    $('#load-modal').classList.add('visible');
}

async function loadWorkflow(id) {
    const data = await (await fetch(`/api/workflows/${id}`)).json();
    if (data.error) return;

    // Clear canvas
    clearCanvas();

    state.workflowId = data.id;
    $('#workflow-name').value = data.name || 'Untitled';

    (data.nodes || []).forEach(n => {
        addNode(n.type, n.x, n.y, { id: n.id, ...n.config });
    });

    state.edges = data.edges || [];
    redrawWires();

    $('#load-modal').classList.remove('visible');
}

async function deleteWorkflow(id) {
    if (!confirm('Delete this workflow?')) return;
    await fetch(`/api/workflows/${id}`, { method: 'DELETE' });
    openLoadModal();
}

function newWorkflow() {
    clearCanvas();
    state.workflowId = null;
    $('#workflow-name').value = 'Untitled Workflow';
}

function clearCanvas() {
    state.nodes = [];
    state.edges = [];
    state.results = {};
    state.selectedNodeId = null;
    state.nodeCounter = 0;
    $('#canvas').innerHTML = '';
    $('#wires-svg').innerHTML = '';
    $('#right-panel').classList.add('hidden');
}

function exportWorkflow() {
    const data = {
        name: $('#workflow-name').value,
        nodes: state.nodes,
        edges: state.edges,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.name.replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

// ─── Templates ───

async function openTemplatesModal() {
    const templates = await (await fetch('/api/templates')).json();
    const list = $('#templates-list');

    list.innerHTML = templates.map(t => `
        <div class="template-card" onclick="loadTemplate('${t.id}')">
            <h4>${esc(t.name)}</h4>
            <p>${esc(t.description)}</p>
        </div>
    `).join('');

    $('#templates-modal').classList.add('visible');
}

async function loadTemplate(id) {
    const templates = await (await fetch('/api/templates')).json();
    const tpl = templates.find(t => t.id === id);
    if (!tpl) return;

    clearCanvas();
    $('#workflow-name').value = tpl.name;

    tpl.nodes.forEach(n => {
        addNode(n.type, n.x, n.y, { id: n.id, ...n.config });
    });

    state.edges = tpl.edges || [];
    redrawWires();

    $('#templates-modal').classList.remove('visible');
}

// ─── Keyboard ───

function setupKeyboard() {
    document.addEventListener('keydown', (e) => {
        // Delete / Backspace — remove selected node
        if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedNodeId) {
            if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') return;
            removeNode(state.selectedNodeId);
        }
        // Ctrl+S — Save
        if (e.ctrlKey && e.key === 's') {
            e.preventDefault();
            saveWorkflow();
        }
        // Ctrl+Enter — Run
        if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault();
            runWorkflow();
        }
        // Ctrl+N — New
        if (e.ctrlKey && e.key === 'n') {
            e.preventDefault();
            newWorkflow();
        }
        // Escape — close modals, deselect
        if (e.key === 'Escape') {
            $$('.modal-overlay').forEach(m => m.classList.remove('visible'));
            if (state.selectedNodeId) {
                state.selectedNodeId = null;
                $$('.node').forEach(n => n.classList.remove('selected'));
                $('#right-panel').classList.add('hidden');
            }
        }
    });
}

// ─── Util ───

function esc(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = String(str);
    return d.innerHTML;
}

// Close modal on overlay click
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) {
        e.target.classList.remove('visible');
    }
});
