# DQM3 Mix Planner

DQM3 の配合ルートを、選択した進捗でスカウト可能なモンスターまたは手持ちモンスターまで逆算する静的Webアプリです。

## 公開URL

<https://littlegirl0820.github.io/DQM3-mix/>

## 起動

```bash
npm run serve
```

表示されたURLをブラウザで開いてください。通常は <http://127.0.0.1:5173/> です。
5173番が使用中の場合は、5174番以降の空いているポートで起動します。

`index.html` をダブルクリックして `file://.../index.html` として開くと、ブラウザの制限で `data/raw/*.json` を読めないため失敗します。

## データ

Monster, synthesis, location, and sprite data are from [MetalKid/Databases](https://github.com/MetalKid/Databases), licensed under MIT. The upstream license is included at [data/METALKID_LICENSE](data/METALKID_LICENSE).
