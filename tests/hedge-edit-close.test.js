const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function extractFunction(source, signature) {
    const start = source.indexOf(signature);
    assert.ok(start !== -1, `Expected to find ${signature}`);
    const openBrace = source.indexOf('{', start);
    assert.ok(openBrace !== -1, `Expected opening brace for ${signature}`);
    const stack = ['code'];
    let inSingle = false;
    let inDouble = false;
    let inLineComment = false;
    let inBlockComment = false;
    let escaped = false;

    for (let i = openBrace; i < source.length; i++) {
        const ch = source[i];
        const next = source[i + 1];
        const mode = stack[stack.length - 1];

        if (inLineComment) {
            if (ch === '\n') inLineComment = false;
            continue;
        }
        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                inBlockComment = false;
                i++;
            }
            continue;
        }
        if (escaped) {
            escaped = false;
            continue;
        }
        if (inSingle || inDouble || mode === 'template') {
            if (ch === '\\') {
                escaped = true;
                continue;
            }
            if (inSingle && ch === "'") { inSingle = false; continue; }
            if (inDouble && ch === '"') { inDouble = false; continue; }
            if (mode === 'template') {
                if (ch === '`') { stack.pop(); continue; }
                if (ch === '$' && next === '{') { stack.push('expr'); i++; continue; }
            }
            continue;
        }

        if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
        if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { stack.push('template'); continue; }

        if (ch === '{') {
            stack.push('code');
        } else if (ch === '}') {
            stack.pop();
            if (stack.length === 1 && mode === 'code') {
                return source.slice(start, i + 1);
            }
        }
    }
    throw new Error(`Unclosed function body for ${signature}`);
}

function createHedgeTestSandbox(initialPositions) {
    const elements = {};
    const ids = [
        'hedgeExistingList',
        'closeHedgeModal',
        'closeHedgeTitle',
        'closeHedgePosId',
        'closeHedgeId',
        'closeHedgeSummary',
        'closeHedgeType',
        'closeHedgePerShareRow',
        'closeHedgePerShareLabel',
        'closeHedgePerShare',
        'closeHedgeProceedsRow',
        'closeHedgeProceedsLabel',
        'closeHedgeProceeds',
        'closeHedgeProceedsHint',
        'closeHedgeDate',
        'closeHedgeNotes',
        'closeHedgePreview',
        'closeHedgeError',
        'closeHedgeSubmitBtn',
        'reopenHedgeBtn'
    ];
    for (const id of ids) {
        elements[id] = {
            id,
            value: '',
            innerHTML: '',
            textContent: '',
            style: { display: 'none', gridColumn: '' }
        };
    }

    let saveCount = 0;
    let displayUpdateCount = 0;
    const toasts = [];

    const context = {
        openPositions: initialPositions,
        getTodayLocal: () => '2026-04-15',
        getAccountSize: () => 100000,
        saveToFirebase: () => { saveCount++; },
        updateAllDisplays: () => { displayUpdateCount++; },
        closeModal: (id) => {
            if (elements[id]) elements[id].style.display = 'none';
        },
        setTimeout: (fn) => { fn(); },
        document: {
            getElementById: (id) => elements[id] || null,
            createElement: () => {
                const node = {
                    style: {},
                    textContent: '',
                    removed: false,
                    remove() { this.removed = true; }
                };
                toasts.push(node);
                return node;
            },
            body: {
                appendChild: () => {}
            }
        }
    };

    const fnSignatures = [
        'function calculatePositionMetrics(pos)',
        'function getHedgeNetCostPerShare(pos)',
        'function renderExistingHedges(pos)',
        'function getActiveCloseHedgeContext()',
        'function updateCloseHedgeTotalFromPerShare()',
        'function updateCloseHedgePerShareFromTotal()',
        'function openCloseHedgeModal(posId, hedgeId)',
        'function updateCloseHedgePreview()',
        'function executeCloseHedge()',
        'function reopenHedge(posId, hedgeId)',
        'function reopenHedgeFromModal()',
        'function deleteHedge(posId, hedgeId)'
    ];

    const scriptSource = fnSignatures.map(sig => extractFunction(html, sig)).join('\n\n');
    vm.createContext(context);
    vm.runInContext(scriptSource, context);

    return {
        context,
        elements,
        toasts,
        getSaveCount: () => saveCount,
        getDisplayUpdateCount: () => displayUpdateCount
    };
}

test('closeHedgeModal markup supports editing closed options, per-share sync, and reopening without native alerts', () => {
    const modalStart = html.indexOf('<div id="closeHedgeModal"');
    const modalEnd = html.indexOf('<!-- Cash Flow Modal -->', modalStart);
    assert.ok(modalStart > 0 && modalEnd > modalStart);
    const modalHtml = html.slice(modalStart, modalEnd);

    assert.match(modalHtml, /style="z-index:\s*1050;"/);
    assert.match(modalHtml, /id="closeHedgePerShare"/);
    assert.match(modalHtml, /id="closeHedgeProceeds"/);
    assert.match(modalHtml, /id="closeHedgeDate"/);
    assert.match(modalHtml, /id="closeHedgeNotes"/);
    assert.match(modalHtml, /id="closeHedgeSubmitBtn"/);
    assert.match(modalHtml, /id="reopenHedgeBtn"/);
    assert.match(modalHtml, /id="closeHedgeError"/);

    // sold_gain must appear before expired so default selection isn't Expired Worthless
    const soldGainIdx = modalHtml.indexOf('value="sold_gain"');
    const expiredIdx = modalHtml.indexOf('value="expired"');
    assert.ok(soldGainIdx > 0 && expiredIdx > soldGainIdx, 'sold_gain should be the first option in closeHedgeType');

    const closeFnCode = extractFunction(html, 'function executeCloseHedge()');
    assert.doesNotMatch(closeFnCode, /\b(alert|prompt|confirm)\s*\(/);
});

test('closed option cards render Edit Close, Reopen, and Delete buttons and settled pricing', () => {
    const { context, elements } = createHedgeTestSandbox([
        {
            id: 101,
            symbol: 'NVDA',
            entryPrice: 100,
            currentPrice: 110,
            initialStop: 90,
            currentStop: 95,
            shares: 200,
            initialShares: 200,
            initialWeight: 22,
            hedges: [
                {
                    id: 5001,
                    optionType: 'call',
                    premium: 800,
                    contracts: 2,
                    strike: 120,
                    expiry: '2026-05-15',
                    closed: true,
                    closeType: 'sold_gain',
                    proceeds: 300,
                    closeDate: '2026-04-14',
                    closeNotes: 'Rolled early'
                },
                {
                    id: 5002,
                    optionType: 'put',
                    premium: 500,
                    contracts: 2,
                    strike: 95,
                    expiry: '2026-05-15',
                    closed: true,
                    closeType: 'sold_gain',
                    proceeds: 700,
                    closeDate: '2026-04-14',
                    closeNotes: ''
                }
            ]
        }
    ]);

    context.renderExistingHedges(context.openPositions[0]);
    const listHtml = elements.hedgeExistingList.innerHTML;

    assert.match(listHtml, /Edit Close/);
    assert.match(listHtml, /Reopen/);
    assert.match(listHtml, /Delete/);
    assert.match(listHtml, /openCloseHedgeModal\(101, 5001\)/);
    assert.match(listHtml, /reopenHedge\(101, 5001\)/);
    assert.match(listHtml, /deleteHedge\(101, 5001\)/);
    assert.match(listHtml, /Bought back:.*\$300\.00/);
    assert.match(listHtml, /Sold for:.*\$700\.00/);
    assert.match(listHtml, /Rolled early/);
});

test('editing a closed covered call updates proceeds, basis calculation, and syncs per-share price', () => {
    const pos = {
        id: 202,
        symbol: 'AAPL',
        entryPrice: 200,
        currentPrice: 205,
        initialStop: 190,
        currentStop: 190,
        shares: 200,
        initialShares: 200,
        initialWeight: 40,
        hedges: [
            {
                id: 7001,
                optionType: 'call',
                premium: 1000,
                contracts: 2,
                strike: 215,
                expiry: '2026-05-15',
                closed: true,
                closeType: 'sold_gain',
                proceeds: 400, // accidentally typed $400 ($2.00/sh)
                closeDate: '2026-04-10',
                closeNotes: 'Typo price'
            }
        ]
    };

    const { context, elements, toasts, getSaveCount, getDisplayUpdateCount } = createHedgeTestSandbox([pos]);

    // Closed call net basis should match calculatePositionMetrics: -(1000 - 400) / 200 = -3.00/sh -> 197.00
    assert.equal(context.getHedgeNetCostPerShare(pos), -3);
    assert.equal(context.calculatePositionMetrics(pos).adjustedPrice, 197);

    // Open Edit Close modal -> fields pre-populated
    context.openCloseHedgeModal(202, 7001);
    assert.equal(elements.closeHedgeModal.style.display, 'block');
    assert.equal(elements.closeHedgeType.value, 'sold_gain');
    assert.equal(elements.closeHedgeProceeds.value, 400);
    assert.equal(elements.closeHedgePerShare.value, 2);
    assert.equal(elements.closeHedgeDate.value, '2026-04-10');
    assert.equal(elements.closeHedgeNotes.value, 'Typo price');
    assert.equal(elements.reopenHedgeBtn.style.display, 'inline-block');
    assert.match(elements.closeHedgeSubmitBtn.textContent, /Save Close Changes/);

    // Edit via per-share input ($1.25/sh * 2 contracts * 100 = $250.00)
    elements.closeHedgePerShare.value = '1.25';
    context.updateCloseHedgeTotalFromPerShare();
    assert.equal(elements.closeHedgeProceeds.value, '250.00');

    elements.closeHedgeDate.value = '2026-04-11';
    elements.closeHedgeNotes.value = 'Corrected fill price';

    context.executeCloseHedge();

    assert.equal(pos.hedges[0].closed, true);
    assert.equal(pos.hedges[0].proceeds, 250);
    assert.equal(pos.hedges[0].closeDate, '2026-04-11');
    assert.equal(pos.hedges[0].closeNotes, 'Corrected fill price');
    assert.equal(elements.closeHedgeModal.style.display, 'none');
    assert.equal(getSaveCount(), 1);
    assert.equal(getDisplayUpdateCount(), 1);
    assert.match(toasts[0].textContent, /Updated closed AAPL option/);

    // Basis updates consistently across both helpers: -(1000 - 250) / 200 = -3.75/sh -> 196.25
    assert.equal(context.getHedgeNetCostPerShare(pos), -3.75);
    assert.equal(context.calculatePositionMetrics(pos).adjustedPrice, 196.25);
});

test('reopenHedge resets closed state and deleteHedge re-renders existing hedges list', () => {
    const pos = {
        id: 303,
        symbol: 'MSFT',
        entryPrice: 400,
        currentPrice: 410,
        initialStop: 380,
        currentStop: 385,
        shares: 100,
        initialShares: 100,
        initialWeight: 40,
        hedges: [
            {
                id: 8001,
                optionType: 'put',
                premium: 600,
                contracts: 1,
                strike: 390,
                expiry: '2027-05-15',
                closed: true,
                closeType: 'sold_gain',
                proceeds: 900,
                closeDate: '2026-04-12',
                closeNotes: 'Wrong hedge closed'
            }
        ]
    };

    const { context, elements } = createHedgeTestSandbox([pos]);
    context.openCloseHedgeModal(303, 8001);
    context.reopenHedgeFromModal();

    assert.equal(pos.hedges[0].closed, false);
    assert.equal(pos.hedges[0].proceeds, 0);
    assert.equal(pos.hedges[0].closeType, null);
    assert.equal(pos.hedges[0].closeDate, null);
    assert.equal(pos.hedges[0].closeNotes, '');
    assert.equal(elements.closeHedgeModal.style.display, 'none');
    assert.match(elements.hedgeExistingList.innerHTML, /Close \/ Expire/);

    context.deleteHedge(303, 8001);
    assert.equal(pos.hedges.length, 0);
    assert.equal(elements.hedgeExistingList.innerHTML, '');
});

test('executeCloseHedge validates missing closing amount inline without closing modal', () => {
    const pos = {
        id: 404,
        symbol: 'META',
        entryPrice: 500,
        currentPrice: 505,
        initialStop: 480,
        currentStop: 480,
        shares: 100,
        initialShares: 100,
        initialWeight: 50,
        hedges: [
            {
                id: 9001,
                optionType: 'put',
                premium: 400,
                contracts: 1,
                closed: false,
                proceeds: 0
            }
        ]
    };

    const { context, elements } = createHedgeTestSandbox([pos]);
    context.openCloseHedgeModal(404, 9001);
    elements.closeHedgeType.value = 'sold_gain';
    elements.closeHedgeProceeds.value = '';
    context.executeCloseHedge();

    assert.equal(elements.closeHedgeModal.style.display, 'block');
    assert.equal(elements.closeHedgeError.style.display, 'block');
    assert.match(elements.closeHedgeError.textContent, /Please enter a closing amount/);
    assert.equal(pos.hedges[0].closed, false);
});
