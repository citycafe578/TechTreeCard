# TechTreeCard

Build a personal skill tree and share it as a link or QR code. TechTreeCard runs in the browser and saves your card and address book locally.

English | [繁體中文](README.zh-TW.md) | [Try TechTreeCard](https://citycafe578.github.io/TechTreeCard/)

## Quick start

1. Select **Edit profile** in the right-hand `[#] My Profile` panel. Add your name, organization, education, intro, avatar URL or website, then select **Save Changes**.
2. Select **[1] Add node**. Click the new node to open its `[o] Node Info` summary, then choose **Edit node**. Set its title, category, importance, comma-separated tags and description. Under **Dependencies**, select **Center** or one or more other nodes. Select **Save Changes** when finished.
3. Under **[7] Settings › share/**, choose which optional profile fields and node descriptions to include. Select **[4] Share**, then **Copy**, or have someone scan the QR code when available.

To delete a node, open **Edit node** and choose **Delete Node**. Closing the node panel returns you to **My Profile**.

## Terminal interface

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

| Command | Use |
| --- | --- |
| **[2] Search** | Filter by tag. In the graph, unmatched nodes fade. In the text list, they are hidden. **Tags** shows the available tags and **Clear** resets the filter. |
| **[3] View** | Switch between the ASCII graph and the text list. Graph controls include **2D View / 3D View**, **Fit View** and **Physics**. **Preview** opens a read-only view of your own card. |
| **[5] Cards** | Browse, search and reopen saved cards. |
| **[6] Files** | Export your current card as JSON or import a card file. |
| **[7] Settings** | Switch the theme or choose which fields to include when sharing. |

Use the number keys for commands, or move through them with Up and Down and press Enter. Press Esc to close a submenu, node panel or dialog.

The ASCII graph opens by default. Drag to rotate, scroll or pinch to zoom, and use a right-button drag or two fingers to pan. In 2D, dragging spins the graph around the center. Choose **Fit View** to recenter the graph, or turn **Physics** off to pause the automatic layout.

## Import a sample or back up your card

Open [the sample card JSON](ssi-card-sample.json) and save the file. In TechTreeCard, select **[6] Files › Import**, choose the file and confirm.

**Import replaces your current card.** Use **[6] Files › Export** first if you want to keep it or move it to another device. Clearing the site's browser data also clears the local copy.

## Sharing and saved cards

The browser generates a self-contained URL and chooses the shortest supported encoding. With DEFLATE, the data goes in the `#d=` fragment and is unpacked in the recipient's browser. Existing share link formats still open. Shares preserve the card's `did:local` identifier, which identifies the card without providing a signature or identity verification.

Node titles, tags and dependencies are included in the share. The `share/` settings control optional profile fields and descriptions. Anyone with the link can read the included data.

- Shared cards open read-only. Select **[4] Save card** to keep a local snapshot. It remains available under **[5] Cards** even if the original URL stops working.
- For large cards, the QR code may omit node descriptions, then tags and the intro. The share dialog labels the reduced version. The copied URL still contains the full selected content.
- If the link exceeds 12,000 characters, shorten descriptions, remove unnecessary nodes, or clear `descriptions` under **[7] Settings › share/**.

## Host your own copy

TechTreeCard is a static site with no build step. Serve the repository root with a static web server. For GitHub Pages, open **Settings → Pages**, choose **Deploy from a branch**, and point it at `main` and `/ (root)`.

Generate share links from the published page. Links include the page's address, so moving the site can break existing links.
