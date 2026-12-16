// ==UserScript==
// @name         文档链接二维码生成器
// @namespace    Violentmonkey Scripts
// @version      2.3
// @description  文档页复制链接后自动生成二维码，支持自动模式（优先原始链接，失败自动切换优化链接），支持天猫国际、京东、拼多多、得物链接优化，二维码图片可拖动+临时消失开关+自定义位置，支持油猴菜单开关与设置面板
// @author       LCJ
// @match        https://*.corp.vipshop.com/*
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @require      https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js
// @icon         https://img.alicdn.com/imgextra/i3/O1CN01CkZbKp27arsx4ktdK_!!6000000007814-2-tps-96-96.png
// @downloadURL  https://14111403448.github.io/demo-test-xyz/doceqr.user.js
// @updateURL    https://14111403448.github.io/demo-test-xyz/doceqr.user.js
// ==/UserScript==
(function() {
    'use strict';

    let isSettingOpen = false;
    let qrContainer = null;
    let zoomedQrContainer = null;
    let currentOriginalUrl = '';
    let mouseX = 0;
    let mouseY = 0;
    let hideTimer = null;
    let showTimer = null;
    let isAltPressed = false;
    let isDraggingModal = false;
    let modalOffsetX = 0;
    let modalOffsetY = 0;
    let isMouseCheckRunning = false;
    let menuToggleCommandId = null;
    let menuSettingsCommandId = null;
    let menuCommandsRegistered = false;

    const BASE_SIZE = 200;
    const JUDGE_RANGE_SCALE = 1.2;
    const HIDE_DELAY = 100;
    const SHOW_DELAY = 300;
    const ZOOMED_SCALE = 0.6;

    // 配置模块
    const ConfigModule = {
        STORAGE_KEYS: {
            BASE_CONFIG: 'doceqr_config',
            CUSTOM_POS: 'doceqr_position'
        },
        DEFAULT_CONFIG: {
            size: 100,
            position: 'rightBottom',
            linkMode: 'auto',
            enableQrImageDrag: false,
            enableHoverHide: false,
            enableQrCode: true,
            enableDoubleClickZoom: true
        },

        getBaseConfig() {
            const saved = GM_getValue(this.STORAGE_KEYS.BASE_CONFIG, this.DEFAULT_CONFIG);
            Object.keys(this.DEFAULT_CONFIG).forEach(key => {
                if (saved[key] === undefined) saved[key] = this.DEFAULT_CONFIG[key];
            });
            return saved;
        },

        saveBaseConfig(config) {
            if (typeof config !== 'object' || config === null) {
                console.error('[文档二维码生成器] 无效的配置数据');
                return;
            }
            
            const sanitizedConfig = {
                size: Math.max(50, Math.min(200, config.size || 100)),
                position: ['leftBottom', 'rightBottom', 'custom'].includes(config.position) ? config.position : 'rightBottom',
                linkMode: ['original', 'optimized', 'auto'].includes(config.linkMode) ? config.linkMode : 'original',
                enableQrImageDrag: Boolean(config.enableQrImageDrag),
                enableHoverHide: Boolean(config.enableHoverHide),
                enableQrCode: Boolean(config.enableQrCode),
                enableDoubleClickZoom: Boolean(config.enableDoubleClickZoom)
            };
            
            GM_setValue(this.STORAGE_KEYS.BASE_CONFIG, sanitizedConfig);
        },

        getCustomPos() {
            const saved = GM_getValue(this.STORAGE_KEYS.CUSTOM_POS);
            if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
                return saved;
            }
            const size = calculateSize(this.getBaseConfig().size);
            const margin = 25;
            return {
                left: window.innerWidth - (size + margin + 20),
                top: window.innerHeight - (size + margin + 20)
            };
        },

        saveCustomPos(pos) {
            const validPos = {
                left: Math.round(Number(pos.left) || 0),
                top: Math.round(Number(pos.top) || 0)
            };
            GM_setValue(this.STORAGE_KEYS.CUSTOM_POS, validPos);
        }
    };

    // URL处理模块
    const UrlProcessor = {
        DEWU_SOURCE_REG: /https?:\/\/www\.dewu\.com\/product-detail\.html\?/i,
        DEWU_REG_SPU: /spuId=(\d+)&?/i,
        DEWU_REG_SKU: /skuId=(\d+)&?/i,
        DEWU_TARGET_HOST: "cdn-m.dewu.com",
        DEWU_TARGET_PATH: "/router/product/ProductDetail",
        JD_REG: /https?:\/\/(item\.jd\.com|npcitem\.jd\.hk)\/\d+\.html/i,
        PDD_REG: /https?:\/\/mobile\.pinduoduo\.com\/goods\//i,
        NO_OPTIMIZE_PARAMS: [
            { key: "maskchannel", value: "bybtrs" },
            { key: "u_channel", value: "bybtqdyh" }
        ],

        processUrl(originalUrl, linkMode) {
            if (!originalUrl || typeof originalUrl !== 'string') {
                return originalUrl;
            }
            
            let processedUrl = originalUrl.replace(/<script[^>]*>.*?<\/script>/gi, '');

            if (this.DEWU_SOURCE_REG.test(processedUrl)) {
                const spuId = processedUrl.match(this.DEWU_REG_SPU)?.[1];
                const skuId = processedUrl.match(this.DEWU_REG_SKU)?.[1];
                if (spuId && skuId) {
                    const params = new URLSearchParams({
                        sourceName: 'pc',
                        spuId: spuId,
                        skuId: skuId
                    });
                    processedUrl = `https://${this.DEWU_TARGET_HOST}${this.DEWU_TARGET_PATH}?${params.toString()}`;
                }
            }

            // 京东链接优化
            if (this.JD_REG.test(processedUrl)) {
                const match = processedUrl.match(/(\d+)\.html/i);
                if (match && match[1]) {
                    processedUrl = `https://item.m.jd.com/product/${match[1]}.html`;
                }
            }

            // 拼多多链接优化
            if (this.PDD_REG.test(processedUrl)) {
                try {
                    const url = new URL(processedUrl);
                    const goodsId = url.pathname.split('/').pop();
                    if (goodsId) {
                        processedUrl = `https://mobile.yangkeduo.com/goods.html?goods_id=${goodsId}`;
                    }
                } catch (e) {
                    handleError(e, '拼多多链接处理失败');
                }
            }

            if (linkMode !== 'optimized') return processedUrl;

            try {
                const params = new URLSearchParams(processedUrl.split('?')[1] || '');
                const hasNoOptimize = this.NO_OPTIMIZE_PARAMS.some(rule => params.get(rule.key) === rule.value);
                if (hasNoOptimize) return processedUrl;

                const url = new URL(processedUrl);
                const urlParams = new URLSearchParams(url.search);

                if (url.hostname.includes('tmall.com') || url.hostname.includes('taobao.com') || url.hostname.includes('tmall.hk')) {
                    if (url.hostname.includes('tmall.hk')) {
                        url.hostname = 'item.taobao.com';
                        if (url.pathname.startsWith('/hk/')) {
                            url.pathname = url.pathname.replace('/hk/', '/');
                        }
                    }
                    const essential = new URLSearchParams();
                    if (urlParams.has('id')) essential.append('id', urlParams.get('id'));
                    if (urlParams.has('skuId')) essential.append('skuId', urlParams.get('skuId'));
                    url.search = essential.toString();
                    return url.toString();
                }

                const redundant = ['spm', 'mi_id', 'upStreamPrice', 'from', 'rk3s', 'rrcfp', 'x-orig-authkey', 'x-orig-expires', 'trackId', 'traceId'];
                redundant.forEach(key => urlParams.delete(key));
                url.search = urlParams.toString();
                return url.toString();
            } catch (e) {
                handleError(e, '链接优化失败');
                return processedUrl;
            }
        },

        isImageUrl(url) {
            try {
                const parsedUrl = new URL(url);
                const path = parsedUrl.pathname.toLowerCase();
                return path.endsWith('.png') || path.endsWith('.jpg') || path.endsWith('.jpeg') || path.endsWith('.gif') || path.endsWith('.webp') || path.endsWith('.svg') || path.endsWith('.bmp');
            } catch (e) {
                const lowerUrl = url.toLowerCase();
                return lowerUrl.endsWith('.png') || lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.gif') || lowerUrl.endsWith('.webp') || lowerUrl.endsWith('.svg') || lowerUrl.endsWith('.bmp');
            }
        },

        isValidUrl(text) {
            if (!text || typeof text !== 'string') return false;
            const trimmed = text.trim();
            if (trimmed.length < 5) return false;
            try {
                const url = trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed;
                return new URL(url).protocol.startsWith('http');
            } catch (e) {
                return false;
            }
        }
    };

    GM_addStyle(`
        .vip-qr-container {
            position: fixed;
            z-index: 9999;
            transition: opacity 0.3s ease;
            opacity: 1;
            pointer-events: auto;
        }
        .vip-qr-container.hidden {
            opacity: 0;
            pointer-events: none;
        }
        .vip-qr-judge-box {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            pointer-events: none;
            z-index: -1;
            background: transparent;
        }
        .vip-qr-code {
            background: white;
            padding: 8px;
            border-radius: 4px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
            cursor: pointer;
        }
        .vip-qr-close {
            position: absolute;
            top: -10px;
            right: -10px;
            width: 22px;
            height: 22px;
            background: #ccc;
            border-radius: 50%;
            cursor: pointer;
            opacity: 0.8;
            transition: all 0.2s;
            z-index: 2;
        }
        .vip-qr-close:hover {
            opacity: 1;
            background: #ff5252;
        }
        .vip-qr-close:before, .vip-qr-close:after {
            content: '';
            position: absolute;
            top: 10px;
            left: 5px;
            width: 12px;
            height: 2px;
            background: white;
        }
        .vip-qr-close:before { transform: rotate(45deg); }
        .vip-qr-close:after { transform: rotate(-45deg); }
        .vip-qr-gear {
            position: absolute;
            top: -10px;
            left: -10px;
            width: 22px;
            height: 22px;
            background: #ccc;
            border-radius: 50%;
            cursor: pointer;
            opacity: 0.8;
            transition: all 0.2s;
            z-index: 2;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .vip-qr-gear:hover {
            opacity: 1;
            background: #2563eb;
        }
        .vip-qr-gear-icon {
            width: 12px;
            height: 12px;
            background-color: white;
            mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='currentColor' d='M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.07-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.74,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.07,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.44-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.47-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z'/%3E%3C/svg%3E");
            mask-size: contain;
        }
        .vip-qr-settings-modal {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            z-index: 10000;
            width: 360px;
            max-width: calc(100vw - 32px);
            max-height: calc(100vh - 48px);
            display: flex;
            flex-direction: column;
            background: #fff;
            border-radius: 16px;
            box-shadow: 0 24px 60px rgba(15, 23, 42, 0.22), 0 4px 16px rgba(15, 23, 42, 0.08);
            overflow: hidden;
            color: #1f2937;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            animation: vip-qr-modal-in 0.18s ease-out;
        }
        .vip-qr-settings-modal *,
        .vip-qr-settings-modal *::before,
        .vip-qr-settings-modal *::after {
            box-sizing: border-box;
        }
        .vip-qr-settings-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 16px 20px;
            background: linear-gradient(180deg, #f8fafc 0%, #ffffff 100%);
            border-bottom: 1px solid #eef2f7;
            cursor: move;
            user-select: none;
        }
        .vip-qr-settings-modal.dragging .vip-qr-settings-header {
            cursor: grabbing;
        }
        .vip-qr-settings-title {
            margin: 0;
            font-size: 16px;
            font-weight: 600;
            color: #0f172a;
            line-height: 1.4;
        }
        .vip-qr-settings-close {
            flex: 0 0 auto;
            width: 28px;
            height: 28px;
            padding: 0;
            border: none;
            border-radius: 8px;
            background: transparent;
            color: #94a3b8;
            cursor: pointer;
            position: relative;
            transition: background 0.15s, color 0.15s;
        }
        .vip-qr-settings-close:hover {
            background: #eef2f7;
            color: #475569;
        }
        .vip-qr-settings-close::before,
        .vip-qr-settings-close::after {
            content: '';
            position: absolute;
            top: 50%;
            left: 50%;
            width: 13px;
            height: 2px;
            border-radius: 1px;
            background: currentColor;
        }
        .vip-qr-settings-close::before {
            transform: translate(-50%, -50%) rotate(45deg);
        }
        .vip-qr-settings-close::after {
            transform: translate(-50%, -50%) rotate(-45deg);
        }
        .vip-qr-settings-body {
            padding: 16px 20px 4px;
            overflow-y: auto;
        }
        .vip-qr-settings-group {
            margin-bottom: 16px;
        }
        .vip-qr-settings-label {
            display: block;
            margin-bottom: 8px;
            font-size: 12px;
            font-weight: 600;
            letter-spacing: 0.02em;
            color: #64748b;
        }
        .vip-qr-settings-options {
            display: flex;
            gap: 4px;
            padding: 4px;
            background: #f1f5f9;
            border-radius: 10px;
        }
        .vip-qr-settings-option {
            flex: 1;
            padding: 7px 10px;
            border-radius: 8px;
            font-size: 13px;
            text-align: center;
            color: #64748b;
            cursor: pointer;
            user-select: none;
            white-space: nowrap;
            transition: all 0.16s ease;
        }
        .vip-qr-settings-option:hover {
            color: #334155;
        }
        .vip-qr-settings-option.active {
            background: #fff;
            color: #2563eb;
            font-weight: 600;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
        }
        .vip-qr-switch-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .vip-qr-switch-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 10px 12px;
            border: 1px solid #eef2f7;
            border-radius: 10px;
            background: #fbfdff;
            transition: border-color 0.15s, background 0.15s;
        }
        .vip-qr-switch-row:hover {
            border-color: #dbe7f5;
            background: #f8fbff;
        }
        .vip-qr-switch-text {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;
        }
        .vip-qr-switch-title {
            font-size: 13px;
            color: #1f2937;
            line-height: 1.4;
        }
        .vip-qr-switch-desc {
            font-size: 11px;
            color: #94a3b8;
            line-height: 1.4;
        }
        .vip-qr-settings-actions {
            display: flex;
            gap: 10px;
            padding: 14px 20px 18px;
            border-top: 1px solid #eef2f7;
            background: #fff;
        }
        .vip-qr-settings-btn {
            flex: 1;
            padding: 9px 16px;
            border-radius: 10px;
            border: none;
            cursor: pointer;
            font-size: 13px;
            font-weight: 600;
            font-family: inherit;
            transition: all 0.15s ease;
        }
        .vip-qr-settings-save {
            background: #2563eb;
            color: #fff;
            box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28);
        }
        .vip-qr-settings-save:hover {
            background: #1d4ed8;
        }
        .vip-qr-settings-save:active {
            transform: translateY(1px);
        }
        .vip-qr-settings-cancel {
            background: #f1f5f9;
            color: #475569;
        }
        .vip-qr-settings-cancel:hover {
            background: #e2e8f0;
        }
        @keyframes vip-qr-modal-in {
            from { opacity: 0; transform: translate(-50%, -47%) scale(0.96); }
            to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
        .vip-qr-preview {
            position: fixed;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 2px dashed #3b82f6;
            border-radius: 12px;
            background: rgba(59, 130, 246, 0.06);
            z-index: 9998;
            cursor: move;
            transition: width 0.2s, height 0.2s;
            box-sizing: border-box;
        }
        .vip-qr-preview-label {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            font-size: 12px;
            font-weight: 600;
            color: #3b82f6;
            user-select: none;
            pointer-events: none;
        }
        html.vip-qr-dragging,
        html.vip-qr-dragging * {
            user-select: none !important;
            -webkit-user-select: none !important;
            cursor: grabbing !important;
        }
        .vip-qr-mask {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(15, 23, 42, 0.42);
            backdrop-filter: blur(2px);
            z-index: 9997;
            pointer-events: auto;
            cursor: pointer;
            animation: vip-qr-fade-in 0.18s ease-out;
        }
        @keyframes vip-qr-fade-in {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        .vip-qr-switch {
            display: flex;
            align-items: center;
            flex: 0 0 auto;
        }
        .vip-qr-switch input {
            width: 38px;
            height: 22px;
            margin: 0;
            appearance: none;
            -webkit-appearance: none;
            border: none;
            border-radius: 11px;
            background: #dbe2ea;
            position: relative;
            outline: none;
            cursor: pointer;
            transition: background 0.2s ease;
        }
        .vip-qr-switch input:checked {
            background: #2563eb;
        }
        .vip-qr-switch input::before {
            content: '';
            position: absolute;
            width: 18px;
            height: 18px;
            border-radius: 50%;
            top: 2px;
            left: 2px;
            background: #fff;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
            transition: left 0.2s ease;
        }
        .vip-qr-switch input:checked::before {
            left: 18px;
        }
        .vip-qr-switch input:focus-visible {
            box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.25);
        }
        .vip-qr-zoomed-container {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            z-index: 10001;
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 4px 30px rgba(0,0,0,0.2);
        }
        .vip-qr-code img, .vip-qr-code canvas {
            cursor: grab;
        }
        .vip-qr-code img:active, .vip-qr-code canvas:active {
            cursor: grabbing;
        }
        .vip-qr-toast {
            position: fixed;
            top: 24px;
            left: 50%;
            transform: translate(-50%, -8px);
            padding: 9px 18px;
            border-radius: 10px;
            background: rgba(15, 23, 42, 0.9);
            color: #fff;
            font-size: 13px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
            z-index: 10003;
            opacity: 0;
            transition: opacity 0.2s ease, transform 0.2s ease;
            pointer-events: none;
        }
        .vip-qr-toast.show {
            opacity: 1;
            transform: translate(-50%, 0);
        }
        .vip-qr-toast.vip-qr-toast-error {
            background: rgba(220, 38, 38, 0.94);
        }
    `);

    // 轻提示
    function showToast(message, isError) {
        document.querySelectorAll('.vip-qr-toast').forEach(el => el.remove());
        const toast = document.createElement('div');
        toast.className = `vip-qr-toast${isError ? ' vip-qr-toast-error' : ''}`;
        toast.textContent = message;
        document.body.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 200);
        }, 1800);
    }

    // 统一错误处理
    function handleError(error, context) {
        console.error(`[文档二维码生成器] ${context}`, error);
        
        if (context.includes('生成失败')) {
            showToast('二维码生成失败，请重试', true);
        }
    }

    function calculateSize(percent) {
        return Math.floor(BASE_SIZE * (percent / 100));
    }

    function applyPosition(container) {
        const margin = 25;
        const config = ConfigModule.getBaseConfig();
        const size = calculateSize(config.size);
        container.style.left = 'auto';
        container.style.top = 'auto';
        container.style.right = 'auto';
        container.style.bottom = 'auto';
        container.style.transform = 'translate(0, 0)';

        if (config.position === 'leftBottom') {
            container.style.left = `${margin}px`;
            container.style.bottom = `${margin}px`;
        } else if (config.position === 'rightBottom') {
            container.style.right = `${margin}px`;
            container.style.bottom = `${margin}px`;
        } else if (config.position === 'custom') {
            const customPos = ConfigModule.getCustomPos();
            container.style.left = `${customPos.left}px`;
            container.style.top = `${customPos.top}px`;
        }
    }

    // 鼠标位置检查（带停止条件，避免永久空转）
    function checkMousePosition() {
        if (isMouseCheckRunning) return;
        isMouseCheckRunning = true;

        const loop = () => {
            // 停止条件：二维码已关闭 / 设置面板打开 / 未开启悬停隐藏
            if (!qrContainer || isSettingOpen) {
                isMouseCheckRunning = false;
                return;
            }
            const config = ConfigModule.getBaseConfig();
            if (!config.enableHoverHide) {
                isMouseCheckRunning = false;
                return;
            }

            if (isAltPressed) {
                clearTimeout(hideTimer);
                clearTimeout(showTimer);
                qrContainer.classList.remove('hidden');
            } else {
                const judgeBox = qrContainer.querySelector('.vip-qr-judge-box');
                if (!judgeBox) {
                    isMouseCheckRunning = false;
                    return;
                }
                const judgeRect = judgeBox.getBoundingClientRect();
                const isInJudgeArea = mouseX >= judgeRect.left && mouseX <= judgeRect.right &&
                                     mouseY >= judgeRect.top && mouseY <= judgeRect.bottom;

                if (isInJudgeArea) {
                    clearTimeout(showTimer);
                    hideTimer = setTimeout(() => qrContainer.classList.add('hidden'), HIDE_DELAY);
                } else {
                    clearTimeout(hideTimer);
                    showTimer = setTimeout(() => qrContainer.classList.remove('hidden'), SHOW_DELAY);
                }
            }

            requestAnimationFrame(loop);
        };

        requestAnimationFrame(loop);
    }

    function clearAllTimers() {
        if (hideTimer) clearTimeout(hideTimer);
        if (showTimer) clearTimeout(showTimer);
        hideTimer = null;
        showTimer = null;
    }

    function setQrDragable(qrElement, enable) {
        const imgElements = qrElement.querySelectorAll('img, canvas');
        imgElements.forEach(el => {
            el.draggable = enable;
            if (enable) {
                el.removeEventListener('dragstart', preventDrag);
            } else {
                el.addEventListener('dragstart', preventDrag);
            }
        });
    }

    function preventDrag(e) {
        e.preventDefault();
    }

    function closeSettingsModalUI() {
        document.querySelectorAll('.vip-qr-settings-modal, .vip-qr-preview').forEach(el => el.remove());
        document.querySelectorAll('.vip-qr-mask').forEach(el => el.remove());
        document.documentElement.classList.remove('vip-qr-dragging');
        isSettingOpen = false;
    }

    function restoreQrAfterModalClose() {
        if (!ConfigModule.getBaseConfig().enableQrCode) return;
        if (currentOriginalUrl) {
            createQRContainer(currentOriginalUrl);
        }
    }

    function cleanupFeatureUI() {
        clearAllTimers();
        isAltPressed = false;
        isDraggingModal = false;
        if (zoomedQrContainer) {
            zoomedQrContainer.remove();
            zoomedQrContainer = null;
        }
        if (qrContainer) {
            qrContainer.remove();
            qrContainer = null;
        }
        closeSettingsModalUI();
        document.querySelectorAll('.vip-qr-container, .vip-qr-zoomed-container, .vip-qr-mask').forEach(el => el.remove());
        currentOriginalUrl = '';
    }

    function updateMenuCommands() {
        const enabled = ConfigModule.getBaseConfig().enableQrCode;
        const canUnregister = typeof GM_unregisterMenuCommand === 'function';

        if (!canUnregister && menuCommandsRegistered) return;

        if (canUnregister) {
            if (menuToggleCommandId != null) {
                GM_unregisterMenuCommand(menuToggleCommandId);
                menuToggleCommandId = null;
            }
            if (menuSettingsCommandId != null) {
                GM_unregisterMenuCommand(menuSettingsCommandId);
                menuSettingsCommandId = null;
            }
        }
        menuCommandsRegistered = true;

        // 菜单顺序：开关在前，设置在后
        const toggleLabel = canUnregister
            ? (enabled ? '二维码功能：已启用（点击停用）' : '二维码功能：已停用（点击启用）')
            : '切换二维码功能开关';
        menuToggleCommandId = GM_registerMenuCommand(toggleLabel, toggleFeatureEnabled);
        menuSettingsCommandId = GM_registerMenuCommand('打开设置面板', openSettingsFromMenu);
    }

    function toggleFeatureEnabled() {
        const config = ConfigModule.getBaseConfig();
        const nextEnabled = !config.enableQrCode;
        config.enableQrCode = nextEnabled;
        ConfigModule.saveBaseConfig(config);

        if (!nextEnabled) {
            cleanupFeatureUI();
        }
        updateMenuCommands();
        showToast(nextEnabled ? '二维码功能已启用' : '二维码功能已停用');
    }

    function openSettingsFromMenu() {
        if (isSettingOpen) return;
        clearAllTimers();
        createSettingsModal();
    }

    function zoomQrCode(url) {
        if (zoomedQrContainer) zoomedQrContainer.remove();

        const fragment = document.createDocumentFragment();
        
        const mask = document.createElement('div');
        mask.className = 'vip-qr-mask';
        fragment.appendChild(mask);

        const maxSize = Math.min(window.innerWidth, window.innerHeight) * ZOOMED_SCALE;

        zoomedQrContainer = document.createElement('div');
        zoomedQrContainer.className = 'vip-qr-zoomed-container';
        const qrId = `qr-zoomed-${Date.now()}`;
        zoomedQrContainer.innerHTML = `
            <div class="vip-qr-code" id="${qrId}"></div>
        `;
        fragment.appendChild(zoomedQrContainer);
        
        document.body.appendChild(fragment);

        try {
            new QRCode(document.getElementById(qrId), {
                text: url,
                width: maxSize,
                height: maxSize,
                colorDark: '#000',
                colorLight: '#fff',
                correctLevel: QRCode.CorrectLevel.H
            });
            const config = ConfigModule.getBaseConfig();
            setQrDragable(zoomedQrContainer, config.enableQrImageDrag);
        } catch (e) {
            handleError(e, '放大二维码生成失败');
        }

        if (qrContainer) {
            qrContainer.style.display = 'none';
        }

        const closeZoom = () => {
            zoomedQrContainer.remove();
            mask.remove();
            zoomedQrContainer = null;
            if (qrContainer) {
                qrContainer.style.display = '';
            }
        };

        mask.addEventListener('click', closeZoom);
        zoomedQrContainer.addEventListener('click', closeZoom);
    }

    function createQRContainer(originalUrl) {
        const config = ConfigModule.getBaseConfig();
        if (!config.enableQrCode) return;

        currentOriginalUrl = originalUrl;
        clearAllTimers();
        if (qrContainer) qrContainer.remove();

        let currentMode = config.linkMode;
        let finalUrl = UrlProcessor.processUrl(originalUrl, currentMode);

        qrContainer = document.createElement('div');
        qrContainer.className = 'vip-qr-container';
        const qrId = `qr-code-${Date.now()}`;
        qrContainer.innerHTML = `
            <div class="vip-qr-judge-box"></div>
            <div class="vip-qr-gear"><div class="vip-qr-gear-icon"></div></div>
            <div class="vip-qr-code" id="${qrId}"></div>
            <div class="vip-qr-close"></div>
        `;
        document.body.appendChild(qrContainer);

        const generateQrCode = () => {
            const size = calculateSize(config.size);
            try {
                new QRCode(document.getElementById(qrId), {
                    text: finalUrl,
                    width: size,
                    height: size,
                    colorDark: '#000',
                    colorLight: '#fff',
                    correctLevel: QRCode.CorrectLevel.H
                });
                
                if (config.enableDoubleClickZoom) {
                    qrContainer.querySelector('.vip-qr-code').addEventListener('dblclick', (e) => {
                        e.stopPropagation();
                        zoomQrCode(finalUrl);
                    });
                }
                
                setQrDragable(qrContainer, config.enableQrImageDrag);
                return true;
            } catch (e) {
                if (currentMode === 'auto') {
                    currentMode = 'optimized';
                    finalUrl = UrlProcessor.processUrl(originalUrl, currentMode);
                    document.getElementById(qrId).innerHTML = '';
                    return false;
                }
                handleError(e, '二维码生成失败');
                qrContainer.querySelector('.vip-qr-code').innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: red;">生成失败</div>';
                return false;
            }
        };

        if (!generateQrCode()) {
            generateQrCode();
        }

        applyPosition(qrContainer);
        const size = calculateSize(config.size);
        const judgeSize = size * JUDGE_RANGE_SCALE;
        qrContainer.querySelector('.vip-qr-judge-box').style.width = `${judgeSize}px`;
        qrContainer.querySelector('.vip-qr-judge-box').style.height = `${judgeSize}px`;

        checkMousePosition();

        qrContainer.querySelector('.vip-qr-close').addEventListener('click', () => {
            clearAllTimers();
            qrContainer.remove();
            qrContainer = null;
        });

        qrContainer.querySelector('.vip-qr-gear').addEventListener('click', () => {
            clearAllTimers();
            createSettingsModal();
        });

        return qrContainer;
    }

    // 事件委托管理鼠标事件
    function setupGlobalEventListeners() {
        let qrOffsetX = 0;
        let qrOffsetY = 0;
        let previewElement = null;
        
        document.addEventListener('mousedown', (e) => {
            // 处理二维码图片/画布拖拽
            const qrCode = e.target.closest('.vip-qr-code');
            const clickedContainer = qrCode?.closest('.vip-qr-container');
            if (qrCode && clickedContainer) {
                const isImageCanvas = e.target.tagName === 'IMG' || e.target.tagName === 'CANVAS';
                if (isImageCanvas && ConfigModule.getBaseConfig().enableQrImageDrag) {
                    return;
                }
                e.preventDefault();
            }
            
            // 处理模态框拖拽（仅标题栏可拖拽）
            const modalHeader = e.target.closest('.vip-qr-settings-header');
            if (modalHeader && !e.target.closest('.vip-qr-settings-close')) {
                const modal = modalHeader.closest('.vip-qr-settings-modal');
                if (modal) {
                    e.preventDefault();
                    const modalRect = modal.getBoundingClientRect();
                    modalOffsetX = e.clientX - modalRect.left;
                    modalOffsetY = e.clientY - modalRect.top;
                    modal.style.transform = 'none';
                    modal.style.left = `${modalRect.left}px`;
                    modal.style.top = `${modalRect.top}px`;
                    modal.classList.add('dragging');
                    isDraggingModal = true;
                    document.documentElement.classList.add('vip-qr-dragging');
                }
            }
            
            // 处理预览框拖拽
            const preview = e.target.closest('.vip-qr-preview');
            if (preview) {
                e.preventDefault();
                previewElement = preview;
                const rect = preview.getBoundingClientRect();
                qrOffsetX = e.clientX - rect.left;
                qrOffsetY = e.clientY - rect.top;
                preview.style.cursor = 'grabbing';
                document.documentElement.classList.add('vip-qr-dragging');
            }
        });
        
        document.addEventListener('mousemove', (e) => {
            // 更新鼠标位置
            mouseX = e.clientX;
            mouseY = e.clientY;           
            // 处理模态框拖拽
            if (isDraggingModal && isSettingOpen) {
                const modal = document.querySelector('.vip-qr-settings-modal');
                if (modal) {
                    modal.style.left = `${e.clientX - modalOffsetX}px`;
                    modal.style.top = `${e.clientY - modalOffsetY}px`;
                }
            }
            
            // 处理预览框拖拽
            if (previewElement) {
                const x = e.clientX - qrOffsetX;
                const y = e.clientY - qrOffsetY;
                previewElement.style.left = `${x}px`;
                previewElement.style.top = `${y}px`;
                previewElement.style.right = 'auto';
                previewElement.style.bottom = 'auto';
                ConfigModule.saveCustomPos({ left: x, top: y });
            }
        });
        
        document.addEventListener('mouseup', () => {
            if (isDraggingModal) {
                isDraggingModal = false;
                const modal = document.querySelector('.vip-qr-settings-modal');
                if (modal) {
                    modal.classList.remove('dragging');
                }
            }
            
            if (previewElement) {
                previewElement.style.cursor = '';
                previewElement = null;
            }
            document.documentElement.classList.remove('vip-qr-dragging');
        });
    }

    // 键盘快捷键支持
    function setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            // Alt + P 快速打开设置
            if (e.altKey && e.key.toLowerCase() === 'p') {
                e.preventDefault();
                if (isSettingOpen) return;
                if (!ConfigModule.getBaseConfig().enableQrCode) {
                    showToast('二维码功能已停用，请从油猴菜单启用');
                    return;
                }
                clearAllTimers();
                createSettingsModal();
            }
            
            // Esc 关闭所有弹窗和二维码
            if (e.key === 'Escape') {
                if (zoomedQrContainer) {
                    zoomedQrContainer.remove();
                    zoomedQrContainer = null;
                    document.querySelector('.vip-qr-mask')?.remove();
                    // 恢复原二维码容器的显示
                    if (qrContainer) {
                        qrContainer.style.display = '';
                    }
                    return;
                }
                
                if (isSettingOpen) {
                    closeSettingsModalUI();
                    restoreQrAfterModalClose();
                    return;
                }
                
                if (qrContainer) {
                    clearAllTimers();
                    qrContainer.remove();
                    qrContainer = null;
                }
            }
        });
    }

    // 浏览器兼容性检查
    function checkBrowserCompatibility() {
        const requiredAPIs = [
            'URL',
            'URLSearchParams',
            'requestAnimationFrame'
        ];

        const missingAPIs = requiredAPIs.filter(api => !window[api]);
        if (missingAPIs.length > 0) {
            console.warn(`[文档二维码生成器] 您的浏览器可能不支持以下API: ${missingAPIs.join(', ')}`);
        }
    }

    function createPreviewBox(sizePercent, position) {
        const preview = document.createElement('div');
        preview.className = 'vip-qr-preview';
        const size = calculateSize(sizePercent);
        const margin = 25;

        preview.style.width = `${size}px`;
        preview.style.height = `${size}px`;
        preview.innerHTML = '<span class="vip-qr-preview-label">预览</span>';
        if (position === 'leftBottom') {
            preview.style.left = `${margin}px`;
            preview.style.bottom = `${margin}px`;
        } else if (position === 'rightBottom') {
            preview.style.right = `${margin}px`;
            preview.style.bottom = `${margin}px`;
        } else if (position === 'custom') {
            const customPos = ConfigModule.getCustomPos();
            preview.style.left = `${customPos.left}px`;
            preview.style.top = `${customPos.top}px`;
        }
        document.body.appendChild(preview);

        return preview;
    }

    function createSettingsModal() {
        closeSettingsModalUI();
        clearAllTimers();
        if (qrContainer) { qrContainer.remove(); qrContainer = null; }
        document.querySelectorAll('.vip-qr-container, .vip-qr-zoomed-container').forEach(el => el.remove());
        if (zoomedQrContainer) {
            zoomedQrContainer.remove();
            zoomedQrContainer = null;
        }
        isSettingOpen = true;

        const fragment = document.createDocumentFragment();
        
        const mask = document.createElement('div');
        mask.className = 'vip-qr-mask';
        fragment.appendChild(mask);

        const config = ConfigModule.getBaseConfig();
        const modal = document.createElement('div');
        modal.className = 'vip-qr-settings-modal';
        modal.innerHTML = `
            <div class="vip-qr-settings-header">
                <h3 class="vip-qr-settings-title">二维码设置</h3>
                <button type="button" class="vip-qr-settings-close" title="关闭" aria-label="关闭"></button>
            </div>
            <div class="vip-qr-settings-body">
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">功能总开关</label>
                    <div class="vip-qr-switch-row">
                        <div class="vip-qr-switch-text">
                            <span class="vip-qr-switch-title">启用二维码功能</span>
                        </div>
                        <div class="vip-qr-switch">
                            <input type="checkbox" id="enableQrCodeSwitch" ${config.enableQrCode ? 'checked' : ''}>
                        </div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">大小</label>
                    <div class="vip-qr-settings-options size-options">
                        <div class="vip-qr-settings-option ${config.size === 100 ? 'active' : ''}" data-size="100" title="大（${calculateSize(100)}×${calculateSize(100)}）">大</div>
                        <div class="vip-qr-settings-option ${config.size === 80 ? 'active' : ''}" data-size="80" title="中（${calculateSize(80)}×${calculateSize(80)}）">中</div>
                        <div class="vip-qr-settings-option ${config.size === 60 ? 'active' : ''}" data-size="60" title="小（${calculateSize(60)}×${calculateSize(60)}）">小</div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">位置</label>
                    <div class="vip-qr-settings-options position-options">
                        <div class="vip-qr-settings-option ${config.position === 'leftBottom' ? 'active' : ''}" data-position="leftBottom">左下</div>
                        <div class="vip-qr-settings-option ${config.position === 'rightBottom' ? 'active' : ''}" data-position="rightBottom">右下</div>
                        <div class="vip-qr-settings-option ${config.position === 'custom' ? 'active' : ''}" data-position="custom">自定义</div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">链接模式</label>
                    <div class="vip-qr-settings-options link-mode-options">
                        <div class="vip-qr-settings-option ${config.linkMode === 'auto' ? 'active' : ''}" data-mode="auto" title="优先使用原始链接生成二维码，若失败则自动切换为优化链接">自动模式</div>
                        <div class="vip-qr-settings-option ${config.linkMode === 'original' ? 'active' : ''}" data-mode="original" title="使用原始链接生成二维码，部分链接会自动转成手机app可识别的地址">原始链接</div>
                        <div class="vip-qr-settings-option ${config.linkMode === 'optimized' ? 'active' : ''}" data-mode="optimized" title="使用清理冗余参数后的短链接生成二维码">优化链接</div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">交互功能</label>
                    <div class="vip-qr-switch-list">
                        <div class="vip-qr-switch-row">
                            <div class="vip-qr-switch-text">
                                <span class="vip-qr-switch-title">图片拖拽插入</span>
                                <span class="vip-qr-switch-desc">开启后可直接拖拽二维码图片</span>
                            </div>
                            <div class="vip-qr-switch">
                                <input type="checkbox" id="enableQrImageDragSwitch" ${config.enableQrImageDrag ? 'checked' : ''}>
                            </div>
                        </div>
                        <div class="vip-qr-switch-row">
                            <div class="vip-qr-switch-text">
                                <span class="vip-qr-switch-title">临时消失</span>
                                <span class="vip-qr-switch-desc">鼠标悬停时暂时隐藏二维码</span>
                            </div>
                            <div class="vip-qr-switch">
                                <input type="checkbox" id="enableHoverHideSwitch" ${config.enableHoverHide ? 'checked' : ''}>
                            </div>
                        </div>
                        <div class="vip-qr-switch-row">
                            <div class="vip-qr-switch-text">
                                <span class="vip-qr-switch-title">双击放大</span>
                                <span class="vip-qr-switch-desc">双击二维码查看大图</span>
                            </div>
                            <div class="vip-qr-switch">
                                <input type="checkbox" id="enableDoubleClickZoomSwitch" ${config.enableDoubleClickZoom ? 'checked' : ''}>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="vip-qr-settings-actions">
                <button type="button" class="vip-qr-settings-btn vip-qr-settings-cancel">取消</button>
                <button type="button" class="vip-qr-settings-btn vip-qr-settings-save">保存设置</button>
            </div>
        `;
        fragment.appendChild(modal);
        
        document.body.appendChild(fragment);

        let currentSize = config.size;
        let currentPosition = config.position;
        let currentLinkMode = config.linkMode;
        let currentEnableDrag = config.enableQrImageDrag;
        let currentEnableHoverHide = config.enableHoverHide;
        let currentEnableQrCode = config.enableQrCode;
        let currentEnableDoubleClickZoom = config.enableDoubleClickZoom;
        let preview = createPreviewBox(currentSize, currentPosition);

        modal.querySelector('#enableQrCodeSwitch').addEventListener('change', (e) => {
            currentEnableQrCode = e.target.checked;
            preview.style.display = currentEnableQrCode ? '' : 'none';
        });

        modal.querySelector('#enableQrImageDragSwitch').addEventListener('change', (e) => {
            currentEnableDrag = e.target.checked;
        });

        modal.querySelector('#enableHoverHideSwitch').addEventListener('change', (e) => {
            currentEnableHoverHide = e.target.checked;
            if (currentEnableHoverHide && currentEnableDoubleClickZoom) {
                currentEnableDoubleClickZoom = false;
                modal.querySelector('#enableDoubleClickZoomSwitch').checked = false;
            }
        });

        modal.querySelector('#enableDoubleClickZoomSwitch').addEventListener('change', (e) => {
            currentEnableDoubleClickZoom = e.target.checked;
            if (currentEnableDoubleClickZoom) {
                currentEnableHoverHide = false;
                modal.querySelector('#enableHoverHideSwitch').checked = false;
            }
        });

        modal.querySelectorAll('.size-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.size-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentSize = parseInt(option.getAttribute('data-size'));
                const size = calculateSize(currentSize);
                preview.style.width = `${size}px`;
                preview.style.height = `${size}px`;
            });
        });

        modal.querySelectorAll('.position-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.position-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentPosition = option.getAttribute('data-position');
                preview?.remove();
                preview = createPreviewBox(currentSize, currentPosition);
                if (!currentEnableQrCode) {
                    preview.style.display = 'none';
                }
            });
        });

        modal.querySelectorAll('.link-mode-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.link-mode-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentLinkMode = option.getAttribute('data-mode');
            });
        });

        const closeModal = () => {
            closeSettingsModalUI();
            restoreQrAfterModalClose();
        };

        modal.querySelector('.vip-qr-settings-save').addEventListener('click', () => {
            const previousEnabled = ConfigModule.getBaseConfig().enableQrCode;
            const newConfig = {
                size: currentSize,
                position: currentPosition,
                linkMode: currentLinkMode,
                enableQrImageDrag: currentEnableDrag,
                enableHoverHide: currentEnableHoverHide,
                enableQrCode: currentEnableQrCode,
                enableDoubleClickZoom: currentEnableDoubleClickZoom
            };
            ConfigModule.saveBaseConfig(newConfig);
            if (previousEnabled !== currentEnableQrCode) {
                updateMenuCommands();
            }

            if (currentEnableQrCode) {
                closeModal();
            } else {
                cleanupFeatureUI();
            }

            if (previousEnabled !== currentEnableQrCode) {
                showToast(currentEnableQrCode ? '二维码功能已启用' : '二维码功能已停用');
            }
        });

        modal.querySelector('.vip-qr-settings-cancel').addEventListener('click', closeModal);
        modal.querySelector('.vip-qr-settings-close').addEventListener('click', closeModal);
        mask.addEventListener('click', closeModal);
    }

    // 初始化
    function init() {
        checkBrowserCompatibility();
        setupGlobalEventListeners();
        setupKeyboardShortcuts();
        updateMenuCommands();

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Alt' || e.key === 'AltLeft' || e.key === 'AltRight') isAltPressed = true;
        });

        document.addEventListener('keyup', (e) => {
            if (e.key === 'Alt' || e.key === 'AltLeft' || e.key === 'AltRight') isAltPressed = false;
        });

        document.addEventListener('copy', () => {
            if (isSettingOpen) return;
            if (zoomedQrContainer) return; // 二维码处于放大状态时，不触发新二维码生成
            if (!ConfigModule.getBaseConfig().enableQrCode) return;
            setTimeout(async () => {
                try {
                    const text = await navigator.clipboard.readText();
                    if (UrlProcessor.isValidUrl(text)) {
                        if (UrlProcessor.isImageUrl(text)) {
                            console.log('检测到图片链接，不生成二维码');
                            return;
                        }
                        if (!ConfigModule.getBaseConfig().enableQrCode) return;
                        createQRContainer(text);
                    }
                } catch (err) {
                    handleError(err, '剪贴板处理失败');
                }
            }, 50);
        });
    }

    init();
})();
