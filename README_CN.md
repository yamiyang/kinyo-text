# Motmot Text

[English](README.md) · **简体中文**　 [![Canvas CI](https://github.com/yamiyang/motmot-text/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/motmot-text/actions/workflows/canvas.yml)

**Motmot Text** 把字符串排成可以绘制、点击和编辑的 Canvas 文本。官网、控件和虚拟表格共用排版逻辑，每个画布上下文独立缓存测量结果，也能在 Worker 中运行。

- 英文优先按单词换行，中文处理常见标点避头尾，组合表情保持完整。
- 短标签按可用宽度省略，保持字形比例。
- 在点击坐标、UTF-16 下标和光标位置之间转换。

[体验文字排版](https://yamiyang.github.io/motmot/?lang=zh#/docs/text) · [安装](https://yamiyang.github.io/motmot/?lang=zh#/docs/ecosystem) · [Motmot 生态](https://github.com/yamiyang/motmot)
