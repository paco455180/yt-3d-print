# 3D 列印排隊

Bambu Lab X2D 的排隊報名網站：上傳切片檔自動估價、照實際路徑播放列印動畫、查進度、回報付款。

- `index.html`：網頁，由 GitHub Pages 提供
- `config.js`：後台網址

訂單、聯絡方式和收款帳號都存在自己的 Google 試算表與雲端硬碟，不會放進這個 repo。
- `Code.gs`：後台程式，貼到 Google 試算表的 Apps Script，安裝步驟寫在檔案開頭
- `admin.html`：管理頁，貼到同一個 Apps Script，只有機器主人登入後能用
- `stage.js`：立體列印動畫，兩個頁面共用
