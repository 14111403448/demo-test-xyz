// ==UserScript==
// @name          消费券复核按钮
// @namespace     http://tampermonkey.net/
// @version       1.0.2
// @description   消费券复核驳回按钮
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
            title: '外网价错误',
            containerClass: 'price-tool-container price-error-tool-container',
            buttons: [
                { text: '系统抓价无误', content: '系统抓价无误', type: 'normal' },
                { text: '价高外网', content: '内网仍价高外网，外网不计算消费券全人群价XXX元', type: 'normal' }
            ]
        },
        sameProductDiffSpec: {
            title: '同款不同规格',
            containerClass: 'price-tool-container spec-diff-tool-container',
            buttons: [
                { text: '颜色/规格不同', content: '同款，颜色/规格不同但价格一致', type: 'normal' },
                { text: '同款同规格', content: '确认是同款商品且同规格', type: 'normal' },
                { text: '穿戴类同款', content: '穿戴类款式相同就算同款', type: 'normal' }
            ]
        },
        nonSameProduct: {
            title: '非同款商品',
            containerClass: 'price-tool-container non-same-tool-container',
            buttons: [
                { text: '确认同款商品', content: '确认是同款商品', type: 'normal' },
                { text: '外网有同款规格', content: '外网有内网同款规格', type: 'danger' }
            ]
        }
    };

    // 文本 -> 分类 key 的映射
    const reasonMap = {
        '外网价错误': 'priceError',
        '同款不同规格': 'sameProductDiffSpec',
        '非同款商品': 'nonSameProduct'
    };

    // 各界面文本判断框选择器（按顺序尝试，取第一个有文本的）
    const REASON_SELECTORS = [
        '.es-form-object:nth-child(5) .el-select__tags',
        '.es-form-object:nth-child(7) .el-select__tags'
    ];

    // 读取第一个标签文本（多个文本以第一个为准）
    function getSelectedReason() {
        for (const sel of REASON_SELECTORS) {
            const tags = document.querySelector(sel);
            const firstTag = tags && tags.querySelector('.el-tag');
            const text = firstTag ? firstTag.textContent.replace(/[×✕✗]/g, '').trim() : '';
            if (text) return text;
        }
        return '';
    }

    // 创建单个按钮
    function createButton(btnConfig) {
        const btn = document.createElement('button');
        btn.className = `price-btn ${btnConfig.type || 'normal'}`;
        btn.textContent = btnConfig.text;
        btn.title = btnConfig.content;

        btn.addEventListener('click', () => {
            const textarea = document.querySelector('.el-form-item__content .el-textarea__inner');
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

    // 上次渲染的分类 key（用于跳过重复渲染）
    let lastRenderedKey = null;
    // 上次弹窗是否可见（用于检测弹窗重新打开）
    let lastDialogVisible = false;

    // 核心渲染逻辑
    function addToolToDialog() {
        const body = document.querySelector('div.el-dialog__body');
        if (!body) {
            lastDialogVisible = false;
            lastRenderedKey = null;
            return;
        }

        // 判断弹窗是否可见
        const wrapper = body.closest('.el-dialog__wrapper') || body.closest('.el-dialog');
        const visible = !((wrapper && wrapper.style.display === 'none') || body.offsetParent === null);

        if (!visible) {
            lastDialogVisible = false;
            lastRenderedKey = null;
            return;
        }

        // 弹窗从关闭→打开，强制重新渲染一次
        if (!lastDialogVisible) {
            lastDialogVisible = true;
            lastRenderedKey = null;
        }

        const reason = getSelectedReason();
        const configKey = reasonMap[reason];

        // 类型没变且已渲染过 → 跳过，避免每秒重复增删 DOM
        if (configKey === lastRenderedKey) return;

        // 移除旧容器
        body.querySelectorAll('.price-tool-container').forEach(container => container.remove());
        lastRenderedKey = configKey;
        if (!configKey) return;

        const activeConfig = toolConfigs[configKey];

        // 创建容器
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

        // 插入到对话框
        body.prepend(container);
    }

    // 初始化
    function init() {
        setInterval(addToolToDialog, 1000);
    }

    // 启动脚本
    init();
})();
