// ==UserScript==
// @name          消费券复核按钮
// @namespace     http://tampermonkey.net/
// @version       1.1.0
// @description   消费券复核驳回按钮（运营页+标注页，点击驳回生成话术）
// @author        LCJ
// @match         https://*.pos-admin.vip.vip.com/*
// @grant         GM_addStyle
// @icon          https://pos-admin-static.vip.vip.com/pos-admin/20250819/icon.png
// @downloadURL  https://14111403448.github.io/demo-test-xyz/xfqan.user.js
// @updateURL    https://14111403448.github.io/demo-test-xyz/xfqan.user.js
// ==/UserScript==

(function() {
    'use strict';

    GM_addStyle(`
        .price-tool-container {
            padding: 15px;
            border-bottom: 1px solid #ebeef5;
            margin-bottom: 15px;
            position: relative;
        }
        .price-btn-group {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 10px;
        }
        .price-btn {
            padding: 6px 12px;
            color: white;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 13px;
            transition: all 0.3s;
        }
        .price-btn:hover { opacity: 0.8; }
        .price-btn.normal { background-color: #409eff; }
        .price-btn.warning { background-color: #e6a23c; }
        .price-btn.danger { background-color: #f56c6c; }
        .price-btn.spec-diff { background-color: #67c23a; }
        .price-btn.fixed { background-color: #f0ad4e; }

        .price-title {
            margin: 0 0 10px 0;
            color: #333;
            font-size: 16px;
            font-weight: bold;
        }
        .price-error-tool-container { background-color: #f0f9eb; }
        .spec-diff-tool-container { background-color: #f0f9eb; }
        .non-same-tool-container { background-color: #fef0f0; }
    `);

    // 分类话术配置
    const toolConfigs = {
        priceError: {
            matchText: '外网价错误',
            title: '外网价错误',
            containerClass: 'price-tool-container price-error-tool-container',
            buttons: [
                { text: '系统抓价无误', content: '系统抓价无误', type: 'normal' },
                { text: '价高外网', content: '前端全人群价xx元，叠加消费券后唯品仍然价高。', type: 'normal' }
            ]
        },
        sameProductDiffSpec: {
            matchText: '同款不同规格',
            title: '同款不同规格',
            containerClass: 'price-tool-container spec-diff-tool-container',
            buttons: [
                { text: '颜色/规格不同', content: '同款，颜色/规格不同但价格一致', type: 'normal' },
                { text: '同款同规格', content: '确认是同款商品且同规格', type: 'normal' },
                { text: '穿戴类同款', content: '穿戴类款式相同就算同款', type: 'normal' }
            ]
        },
        nonSameProduct: {
            matchText: '非同款商品',
            title: '非同款商品',
            containerClass: 'price-tool-container non-same-tool-container',
            buttons: [
                { text: '确认同款商品', content: '确认是同款商品', type: 'normal' },
                { text: '外网有同款规格', content: '外网有内网同款规格', type: 'danger' }
            ]
        }
    };

    // 当前场景文本（用于弹窗出现后生成按钮）
    let currentSceneText = '';

    // 从表格行里提取"理由"文本
    // 兼容两种页面：
    //   运营页 consumerCouponAudit      —— "申诉理由：外网价错误"
    //   标注页 consumerCouponOutsourcing —— "标注类型：外网价错误"
    function extractReasonText(row) {
        const els = row.querySelectorAll('div, span, label, p');
        let best = '';
        for (const el of els) {
            const t = (el.textContent || '').trim();
            const m = t.match(/^(?:申诉理由|标注类型|申诉类型|申诉原因)\s*[:：]\s*(.+)$/);
            if (m) {
                const val = m[1].trim();
                if (val && !val.includes('申诉内容') && (best === '' || val.length < best.length)) {
                    best = val;
                }
            }
        }
        return best;
    }

    // 创建单个按钮
    function createButton(btnConfig) {
        const btn = document.createElement('button');
        btn.className = `price-btn ${btnConfig.type || 'normal'}`;
        btn.textContent = btnConfig.text;
        btn.title = btnConfig.content;

        btn.addEventListener('click', () => {
            let textarea = null;
            // 优先找"驳回原因"对应的文本框（标注页有多个 textarea）
            const formItems = document.querySelectorAll('.el-form-item');
            for (const fi of formItems) {
                const label = fi.querySelector('.el-form-item__label');
                if (label && (label.textContent || '').includes('驳回原因')) {
                    textarea = fi.querySelector('.el-textarea__inner, textarea');
                    if (textarea) break;
                }
            }
            // 兜底：退回原来的通用选择
            if (!textarea) {
                textarea = document.querySelector('.el-form-item__content .el-textarea__inner');
            }
            if (textarea) {
                textarea.value = btnConfig.content;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                textarea.dispatchEvent(new Event('change', { bubbles: true }));
                const formItem = textarea.closest('.el-form-item');
                formItem && formItem.dispatchEvent(new CustomEvent('el.form.change'));
                textarea.focus();
            }
        });
        return btn;
    }

    // 根据场景文本渲染按钮到弹窗
    function renderButtonsByScene(sceneText) {
        const body = document.querySelector('div.el-dialog__body');
        if (!body) return;
        // 判断弹窗是否可见
        const wrapper = body.closest('.el-dialog__wrapper') || body.closest('.el-dialog');
        const visible = !((wrapper && wrapper.style.display === 'none') || body.offsetParent === null);
        if (!visible) return;

        body.querySelectorAll('.price-tool-container').forEach(container => container.remove());

        const configKey = Object.keys(toolConfigs).find(key => toolConfigs[key].matchText === sceneText.trim());
        if (!configKey) return;
        const activeConfig = toolConfigs[configKey];

        const container = document.createElement('div');
        container.className = activeConfig.containerClass;

        const title = document.createElement('h4');
        title.className = 'price-title';
        title.textContent = activeConfig.title;
        container.appendChild(title);

        const buttonGroup = document.createElement('div');
        buttonGroup.className = 'price-btn-group';
        activeConfig.buttons.forEach(btnConfig => buttonGroup.appendChild(createButton(btnConfig)));
        container.appendChild(buttonGroup);

        body.prepend(container);
    }

    // 监听"驳回"按钮点击
    function listenRejectButtonClick() {
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.el-button');
            if (!btn) return;
            const btnText = (btn.textContent || '').trim();
            if (btnText !== '驳回') return;

            // 找到按钮所在行
            const row = btn.closest('tr.el-table__row');
            if (!row) return;
            const siblings = row.parentElement.querySelectorAll('tr.el-table__row');
            const index = Array.from(siblings).indexOf(row);
            if (index < 0) return;

            // 用相同索引，去主体区域找同一行（兼容固定列/主体两种布局）
            const bodyRows = document.querySelectorAll('.el-table__body-wrapper .el-table__row');
            const bodyRow = bodyRows[index];
            if (!bodyRow) return;

            // 读取理由
            const sceneText = extractReasonText(bodyRow);
            if (!sceneText) return;

            currentSceneText = sceneText;
            renderButtonsByScene(sceneText);
        });
    }

    // 初始化
    function init() {
        listenRejectButtonClick();
        // 弹窗是异步弹出的，轮询兜底：弹窗出现后补渲染
        setInterval(() => { currentSceneText && renderButtonsByScene(currentSceneText); }, 500);
    }

    // 启动脚本
    init();
})();
