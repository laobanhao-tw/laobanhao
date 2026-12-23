import { channelId, secret } from './lineFake'

export const signIn = (captcha: string, unrelated: string) => `
  <iframe title="reCAPTCHA" src="${captcha}/recaptcha/start"></iframe>
  <iframe title="unrelated" src="${unrelated}/other"></iframe>
  <a href="/account/@710abcde">秋日書店</a><br><a href="/account/@haru">春日雜貨店</a>`

export const messagingApi = `<main>
  <h2>Messaging API</h2>
  <section>
    <label>狀態</label><div>使用中</div>
    <label>Channel資訊</label>
    <div><div>Channel ID</div><div>${channelId}<span><button type="button">複製</button></span></div></div>
    <div><div>Channel secret</div><div>${secret}<span><button type="button">複製</button></span></div></div>
    <label>Webhook網址</label>
    <input type="text" name="webhookEndpoint" placeholder="https://"><button type="button">儲存</button>
  </section>
</main>`

export const response = `<main id="contents">
  <h2>回應設定</h2>
  <section>
    <h3>回應功能</h3>
    <div><label>聊天</label><div><div><shared-switch data-shared value="on" checked></shared-switch></div><small>可透過聊天與好友互動。</small></div></div>
    <div><label>加入好友的歡迎訊息</label><div><shared-switch data-shared value="on" checked></shared-switch><small>...</small></div></div>
    <div><label>Webhook</label><div><shared-switch data-shared value="on" disabled></shared-switch><small>如需操作Webhook，請在Messaging API的設定畫面中設定Webhook網址。</small></div></div>
    <h3>聊天的回應方式</h3>
    <div><label>回應時間</label><div><div><shared-switch data-shared value="on"></shared-switch></div></div></div>
    <div><label>回應方式</label>
      <toly-radio-group>
        <toly-radio class="response-option"><label for="radio-group:17:radio:input:MANUAL">手動聊天</label><input type="radio" id="radio-group:17:radio:input:MANUAL" name="g17" value="MANUAL"></toly-radio>
        <toly-radio class="response-option"><label for="radio-group:17:radio:input:AUTO_RESPONSE">手動聊天＋自動回應訊息</label><input type="radio" id="radio-group:17:radio:input:AUTO_RESPONSE" name="g17" value="AUTO_RESPONSE" checked></toly-radio>
      </toly-radio-group>
    </div>
  </section>
</main>`

// Also serialized into the fake manager page.
export function defineControls(save: (path: string) => void) {
  customElements.define('shared-switch', class extends HTMLElement {
    connectedCallback() {
      const root = this.attachShadow({ mode: 'open' })
      root.innerHTML = '<label data-state><input type="checkbox" role="switch"><div aria-hidden="true"></div><span><slot></slot></span></label>'
      const input = root.querySelector('input')!
      input.checked = this.hasAttribute('checked')
      input.disabled = this.hasAttribute('disabled')
      input.onchange = () => {
        this.toggleAttribute('checked', input.checked)
        if (this.parentElement!.previousElementSibling?.textContent === 'Webhook') save('/hook/' + input.checked)
      }
    }
  })
  for (const tag of ['toly-radio-group', 'toly-radio']) {
    customElements.define(tag, class extends HTMLElement {
      connectedCallback() {
        this.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>'
        if (tag === 'toly-radio-group') this.onchange = event => {
          const selected = (event.target as HTMLInputElement).value
          for (const radio of this.querySelectorAll('input')) {
            const next = radio.cloneNode() as HTMLInputElement
            next.checked = next.defaultChecked = next.value === selected
            radio.replaceWith(next)
            radio.checked = radio.defaultChecked
          }
          save('/auto/' + (selected === 'AUTO_RESPONSE'))
        }
      }
    })
  }
}
