# TechTreeCard

把個人技能做成一棵可以互動的樹，再用連結或 QR Code 分享。TechTreeCard 在瀏覽器中執行，名片和名片夾都儲存在本機。

[English](README.md) | 繁體中文 | [立即試用](https://citycafe578.github.io/TechTreeCard/)

## 快速開始

1. 在右側的 `[#] My Profile` 選取 **Edit profile**。填寫姓名、單位、學歷、簡介、頭像網址或個人網站，再按 **Save Changes**。
2. 按左側的 **[1] Add node**。點選新節點，在 `[o] Node Info` 摘要中按 **Edit node**。設定名稱、分類、重要度、以逗號分隔的標籤和說明。在 **Dependencies** 勾選 **Center** 或其他節點，可以勾選多個依賴。完成後按 **Save Changes**。
3. 在 **[7] Settings › share/** 選擇要公開的個人欄位和節點說明。按 **[4] Share**，再按 **Copy** 複製連結，也可以請對方掃描畫面上的 QR Code。

要刪除節點，進入 **Edit node** 後按 **Delete Node**。關閉節點面板後，右側會回到 **My Profile**。

## 終端介面

```text
./ssi-card/
|-- [1] Add node
|-- [2] Search/
|-- [3] View/
|-- [4] Share
|-- [5] Cards
|-- [6] Files/
`-- [7] Settings/
```

| 命令 | 用途 |
| --- | --- |
| **[2] Search** | 按標籤篩選。圖形檢視會淡化不符的節點，文字清單會隱藏它們。**Tags** 顯示可用標籤，**Clear** 清除篩選。 |
| **[3] View** | 切換 ASCII 技能樹和文字清單。圖形檢視可切換 **2D View / 3D View**、使用 **Fit View** 或調整 **Physics**。**Preview** 可用唯讀模式預覽自己的名片。 |
| **[5] Cards** | 瀏覽、搜尋或重新開啟已儲存的名片。 |
| **[6] Files** | 匯出目前的名片 JSON，或匯入名片檔。 |
| **[7] Settings** | 切換深淺主題，並選擇分享欄位。 |

可以用數字鍵執行命令，也可以用上下鍵移動，再按 Enter 選取。按 Esc 可關閉子選單、節點面板或對話框。

預設開啟 ASCII 技能樹。拖曳可旋轉，滾輪或雙指可縮放，右鍵拖曳或雙指可平移。在 2D 模式下，拖曳會讓技能樹繞中心旋轉。按 **Fit View** 可重新取景，關閉 **Physics** 可暫停自動排版。

## 匯入範例與備份

下載 [範例名片 JSON](ssi-card-sample.json)。在 TechTreeCard 選取 **[6] Files › Import**，挑選檔案後確認匯入。

**匯入會取代目前的名片。** 想備份或搬到另一台裝置，請先到 **[6] Files › Export** 匯出。清除網站的瀏覽器資料也會清除本機名片。

## 分享連結與名片夾

瀏覽器會產生自帶名片資料的網址，並選用最短的可用格式。使用 DEFLATE 時，資料放在 `#d=` 網址片段，由收件者的瀏覽器解壓。舊格式的連結仍可開啟。分享會保留名片的 `did:local` 識別碼。它用於識別名片，名片本身沒有簽章或身分驗證。

分享會包含節點名稱、標籤和依賴。`share/` 可控制要公開的個人欄位和節點說明。任何取得連結的人都可讀取其中的資料。

- 收到的名片以唯讀模式開啟。按 **[4] Save card** 可儲存本機快照，即使原始連結失效，也能從 **[5] Cards** 開啟。
- 名片太大時，QR Code 會先省略節點說明，再省略標籤與個人簡介，對話框會標明使用精簡版。複製的連結仍會保留所有選擇公開的內容。
- 如果網址超過 12,000 字元，可縮短說明、移除不需要的節點，或在 **[7] Settings › share/** 取消勾選 `descriptions`。

## 架設自己的版本

TechTreeCard 是靜態網站，直接用靜態伺服器提供專案根目錄即可。若使用 GitHub Pages，在 **Settings → Pages** 選擇 **Deploy from a branch**，來源設為 `main` 和 `/ (root)`。

請從已發佈的頁面產生分享連結。網址包含頁面的位址，搬站後舊連結可能失效。
