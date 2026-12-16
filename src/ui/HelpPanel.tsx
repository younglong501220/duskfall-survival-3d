import { useState } from 'react';

// 說明視窗：分頁講怎麼玩、操作、生存、危險。標題畫面和遊戲裡都打得開。
type Tab = 'start' | 'keys' | 'survive' | 'danger';

const TABS: { id: Tab; label: string }[] = [
  { id: 'start', label: '怎麼玩' },
  { id: 'keys', label: '操作' },
  { id: 'survive', label: '生存' },
  { id: 'danger', label: '危險' },
];

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3 py-1.5 text-sm">
      <div className="w-24 shrink-0 font-bold text-[#e9d29a]">{k}</div>
      <div className="text-[#e6dcc6]">{v}</div>
    </div>
  );
}

function Tip({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 rounded-xl bg-white/6 p-3">
      <div className="mb-1 font-black">
        {icon} {title}
      </div>
      <div className="text-sm leading-relaxed text-[#e6dcc6]">{children}</div>
    </div>
  );
}

export function HelpPanel({ onClose, touch }: { onClose: () => void; touch: boolean }) {
  const [tab, setTab] = useState<Tab>('start');
  return (
    <div data-testid="help-panel" className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={onClose}>
      <div className="panel flex max-h-[92%] w-[560px] max-w-full flex-col rounded-2xl" onClick={(e) => e.stopPropagation()} style={{ marginTop: 'env(safe-area-inset-top)' }}>
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <div className="text-lg font-black">❓ 遊戲說明</div>
          <div className="flex-1" />
          <button data-testid="help-close" className="h-9 w-9 rounded-full bg-white/12 text-lg" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="flex gap-1.5 px-4 pt-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              data-testid={`help-tab-${t.id}`}
              className={`flex-1 rounded-xl py-2 text-sm font-bold ${tab === t.id ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div data-testid="help-body" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {tab === 'start' && (
            <>
              <p className="mb-3 text-sm leading-relaxed text-[#e6dcc6]">
                你在一座被殭屍佔據的小鎮醒來。小鎮在地圖中間，松林和荒野圍在外圈。目標是活下去：顧好身體，撐過一天又一天。
              </p>
              <Tip icon="🏚️" title="第一天先做什麼">
                1. 搜起點小屋的冰箱、流理台和藥櫃，拿水、食物和藥。
                <br />
                2. 去五金行找鐵鎚、木板和鐵釘，晚上可以把門窗釘起來。
                <br />
                3. 天黑前回到屋裡，打開手電筒或生一堆營火。
              </Tip>
              <Tip icon="🗺️" title="找東西">
                打開全圖（{touch ? '右上 🗺️' : 'M 鍵'}），選一樣想找的東西，地圖會標出可能放在哪幾棟房子、哪幾台車。綠色是確定還有，黃色是還沒搜過、可能有。
              </Tip>
              <Tip icon="💾" title="存檔">
                每 30 秒自動存在這台裝置的瀏覽器裡。設定裡也可以「存檔並回到標題」。換手機或清除瀏覽器資料，存檔就不見了。
              </Tip>
            </>
          )}

          {tab === 'keys' &&
            (touch ? (
              <>
                <Row k="移動" v="左下按住拖動；推到底就會跑" />
                <Row k="攻擊" v="右下紅色大鈕；會自動轉向附近的殭屍" />
                <Row k="動作鈕" v="靠近門、櫃子、樹、水源時出現，按下去開門、搜刮、採集" />
                <Row k="換彈" v="攻擊鈕旁邊的 🔄（拿槍時才有）" />
                <Row k="手電筒" v="🔦 按一下開關，下面的條是電量" />
                <Row k="釘木板" v="靠近門窗時出現 🔨" />
                <Row k="轉鏡頭" v="在畫面空白處左右滑；兩指捏合可以拉近拉遠；太快或太慢在 ⚙️ 調靈敏度" />
                <Row k="右上按鈕" v="🎒 背包 · 🔨 合成 · 🩺 身體 · 🗺️ 地圖 · ⚙️ 設定" />
                <Row k="橫放或直放" v="都可以玩；橫放畫面比較寬，看得比較遠" />
                <Row k="全螢幕" v="用瀏覽器的「加到主畫面」，之後從桌面圖示打開，就沒有網址列" />
              </>
            ) : (
              <>
                <Row k="WASD / 方向鍵" v="移動；按住 Shift 跑" />
                <Row k="滑鼠左鍵 / J" v="攻擊；會自動轉向附近的殭屍" />
                <Row k="F / 空白鍵" v="開門、搜刮、採集、喝水、睡覺" />
                <Row k="R" v="換彈" />
                <Row k="L" v="手電筒（或火把）開關" />
                <Row k="G" v="釘木板封門窗" />
                <Row k="Q / E" v="轉鏡頭；按住滑鼠拖動也可以，滾輪拉近拉遠" />
                <Row k="B / Tab" v="背包" />
                <Row k="C" v="合成" />
                <Row k="H" v="身體與傷勢" />
                <Row k="M" v="全圖" />
                <Row k="? / F1" v="打開這個說明" />
                <Row k="Esc" v="關掉視窗" />
              </>
            ))}

          {tab === 'survive' && (
            <>
              <Tip icon="❤️" title="六個數值">
                生命、飽食、水分、理智、精力、體溫。飽食和水分太低會一直扣血；精力太低走不快；體溫太低會發冷、失溫。
              </Tip>
              <Tip icon="🩺" title="傷勢（14 個部位）">
                頭、脖子、胸腹、腰胯，加上左右的上臂、前臂、大腿、小腿和腳，各自會受傷。流血要先包紮：布條可以止血，消毒繃帶更乾淨。撕裂傷可以縫合。傷口髒了會發炎化膿，要用酒精消毒，嚴重時吃抗生素。
              </Tip>
              <Tip icon="🔥" title="營火與煮東西">
                用草和木頭做營火包，放下後點火、加柴。營火旁可以烤食物、把生水煮成開水；再放一口鍋就能煮湯。生水和生肉容易吃壞肚子。
              </Tip>
              <Tip icon="🛏️" title="睡覺">
                在床或草蓆上睡覺，時間會快轉。睡前把門窗釘好，有殭屍撞門你會被嚇醒。
              </Tip>
              <Tip icon="🌧️" title="天氣">
                會有晴天、陰天、下雨、暴風雨和起霧。在外面淋雨、吹風體溫會掉，躲進屋裡或靠近營火就好。雨聲會蓋過你的腳步聲；起霧時你看不遠，殭屍也看不清楚你。
              </Tip>
            </>
          )}

          {tab === 'danger' && (
            <>
              <Tip icon="🧟" title="殭屍">
                會看、會聽、會追。跑步、開槍、釘木板都很吵，會把附近的殭屍引過來。被抓到可能抓傷、撕裂或咬傷，有機會染上病毒。
              </Tip>
              <Tip icon="☣️" title="殭屍病毒">
                染上後一陣子會開始發燒、精神變差，大約三天後撐不住。目前沒有解藥，最好的辦法是別被咬。
              </Tip>
              <Tip icon="🚪" title="門窗">
                殭屍會撞門、打破窗戶爬進來。用鐵鎚、木板和鐵釘可以在一扇門窗上釘三塊木板，撐比較久。
              </Tip>
              <Tip icon="🌑" title="暗影">
                晚上沒光又理智太低時，黑暗裡會出現暗影。手電筒照牠、拿火把、待在營火旁都能把牠逼退。白天、睡飽、吃飽能讓理智回來。
              </Tip>
              <Tip icon="🔫" title="武器">
                拳頭、小刀、石斧、矛、釘刺球棒都能近戰；手槍和霰彈槍威力大但子彈少，而且槍聲傳很遠。警察局的槍械保險箱要用撬棍打開。
              </Tip>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
