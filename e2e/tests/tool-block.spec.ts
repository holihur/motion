import { expect, test } from "../helpers/fixtures"
import { createPage, getPage, listWorkspaces } from "../helpers/api"
import { signIn } from "../helpers/account"

test("toolbox converts time, Base64, ciphers and number bases", async ({ page, request }) => {
  test.setTimeout(180_000)
  const account = await signIn(page, request)
  const [workspace] = await listWorkspaces(request, account.token)
  const target = await createPage(request, account.token, workspace.id, {
    title: "Toolbox lab",
    blocks: [
      {
        id: "toolbox-e2e",
        type: "tool",
        text: "",
        tool: { kind: "time", input: "1700000000", direction: "encode", fromBase: 10 },
      } as never,
    ],
  })

  await page.goto(`/page/${target.id}`)
  await expect(page.getByText("Toolbox", { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText("2023-11-14T22:13:20.000Z", { exact: true })).toBeVisible()
  await expect(page.getByText("1700000000", { exact: true })).toBeVisible()
  await expect(page.getByText("Relative time", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Base64", exact: true }).click()
  await page.getByLabel("Input").fill("hello")
  await expect(page.getByLabel("Output")).toHaveValue("aGVsbG8=")

  await page.getByRole("button", { name: "Swap", exact: true }).click()
  await expect(page.getByLabel("Input")).toHaveValue("aGVsbG8=")
  await expect(page.getByLabel("Output")).toHaveValue("hello")

  await page.getByLabel("Input").fill("5L2g5aW9")
  await expect(page.getByLabel("Output")).toHaveValue("你好")

  // Each tool keeps its own draft: the radix tab starts empty.
  await page.getByRole("button", { name: "Number base", exact: true }).click()
  await expect(page.getByLabel("Input")).toHaveValue("")
  await page.getByRole("button", { name: "Base64", exact: true }).click()
  await expect(page.getByLabel("Input")).toHaveValue("5L2g5aW9")

  await page.getByRole("button", { name: "Cipher", exact: true }).click()
  await page.getByLabel("Passphrase").fill("correct horse battery")
  await page.getByLabel("Plain text").fill("top secret")
  await expect(page.getByLabel("Ciphertext")).toHaveValue(/^motion1\./, { timeout: 15_000 })
  const token = await page.getByLabel("Ciphertext").inputValue()

  await page.getByRole("button", { name: "Decrypt", exact: true }).click()
  await page.getByLabel("Ciphertext").fill(token)
  await expect(page.getByLabel("Plain text")).toHaveValue("top secret", { timeout: 15_000 })

  await page.getByRole("button", { name: "Number base", exact: true }).click()
  await page.getByLabel("Input").fill("0xff")
  await expect(page.getByText("11111111", { exact: true })).toBeVisible()
  await expect(page.getByText("377", { exact: true })).toBeVisible()

  await expect
    .poll(async () => (await getPage(request, account.token, target.id)).blocks[0]?.tool)
    .toMatchObject({ kind: "radix", input: "0xff" })

  await page.reload()
  await expect(page.getByText("Toolbox", { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("button", { name: "Number base", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByLabel("Input")).toHaveValue("0xff")
  await expect(page.getByText("255", { exact: true })).toBeVisible()

  const saved = await getPage(request, account.token, target.id)
  expect(saved.blocks[0]?.tool).toMatchObject({ kind: "radix", input: "0xff" })
})
