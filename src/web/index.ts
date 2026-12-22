import '../renderer/styles.css'
import './phone.css'
import { browserOffice, officeKey } from './host'
import { initPhone } from '../renderer/Phone'

try {
  window.office = browserOffice(localStorage, import.meta.env.VITE_CLOUD_URL || location.origin)
  initPhone()
  void import('../renderer/index')
} catch {
  const root = document.getElementById('root')!
  root.innerHTML = `<main class="recovery">
    <h1>老闆好</h1>
    <p role="alert">讀不到這支手機的辦公室資料，請先重新整理，或確認瀏覽器允許儲存資料。</p>
    <button class="primary">重新整理</button>
    <button>重設手機辦公室</button>
  </main>`
  const [reload, reset] = root.querySelectorAll('button')
  reload.onclick = () => location.reload()
  reset.onclick = () => {
    if (!confirm('重設會清除這支手機上的辦公室、草稿和帳號資料，剩餘點數也可能無法取回。確定要重設嗎？')) return
    try {
      localStorage.removeItem(officeKey)
      location.reload()
    } catch {
      root.querySelector('p')!.textContent = '請允許瀏覽器儲存網站資料，再重新整理。'
    }
  }
}
