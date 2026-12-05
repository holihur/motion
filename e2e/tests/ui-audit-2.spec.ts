import { expect, test } from "../helpers/fixtures"
import { signIn } from "../helpers/account"

test("capture more ui audit screens", async ({ page, request }) => {
  const account = await signIn(page, request)
  const responses: string[] = []
  page.on("response", (response) => {
    if (response.url().includes("/api/")) responses.push(`${response.status()} ${response.url()}`)
  })
  await page.goto("/ai")
  await page.waitForTimeout(8000)
  await page.screenshot({ path: "/tmp/audit-ai-long.png" })
  console.log(responses.filter((line) => !line.startsWith("200 ")).join("\n"))

  await page.getByRole("button", { name: /Welcome to Motion/ }).first().click()
  await page.waitForTimeout(1200)
  const pageId = page.url().split("/page/")[1]?.split(/[/?#]/)[0]
  await page.goto(`/page/${pageId}/settings`)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: "/tmp/audit-page-settings.png" })

  await page.goto(`/page/${pageId}`)
  await page.waitForTimeout(1200)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: "/tmp/audit-mobile-editor.png" })

  await page.goto("/")
  await page.waitForTimeout(500)
  await page.locator("header").getByRole("button", { name: "Settings" }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: "/tmp/audit-mobile-settings.png" })
})
