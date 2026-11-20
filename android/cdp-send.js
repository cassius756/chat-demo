;(() => {
  const ta = document.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
  setter.call(ta, 'Summarize this page in one sentence: https://example.com')
  ta.dispatchEvent(new Event('input', { bubbles: true }))
  return new Promise((resolve) =>
    setTimeout(() => {
      document.querySelector('button[aria-label="发送"]').click()
      resolve({ sent: true })
    }, 200)
  )
})()
