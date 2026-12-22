// 用生产模式的 React 测量本地操作，宿主和有道响应均由测试替身提供。
// 可先用 tsc --outDir .test-dist/before 保存原版，再运行 npm run bench -- .test-dist/before。
process.env.NODE_ENV = "production";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { setImmediate: tick } = require("node:timers/promises");
const React = require("react");
const { create, unstable_batchedUpdates: batch } = require("react-test-renderer");
const host = require("./host.cjs");

async function waitForView(ready) {
  const deadline = performance.now() + 2000;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error("等待界面更新超时");
    await tick();
  }
}

async function measure(name, count, run) {
  const samples = [];
  for (let round = 0; round < 14; round++) {
    const start = performance.now();
    await run(count);
    if (round >= 3) samples.push(((performance.now() - start) * 1000) / count);
  }
  return [name, samples.sort((a, b) => a - b)[5]];
}

async function benchmark(dir) {
  const Main = require(resolve(dir, "youdao_translate.js")).default;
  const rows = [];
  host.reset();
  for (const lines of [1, 100, 5000, 20000]) {
    const fallbackText = "// HelloWorld\r\n".repeat(lines);
    const view = create(React.createElement(Main, { fallbackText, launchContext: { editOnly: true } }));
    const list = () => view.root.findByType(host.List).props;
    await waitForView(() => !list().isLoading);
    const count = lines >= 5000 ? 40 : 500;
    rows.push(
      await measure(`替换 ${lines} 行选文后连续输入`, count, (n) => {
        for (let i = 0; i < n; i++) batch(() => list().onSearchTextChange("新原文" + i));
      })
    );
    assert.equal(list().searchText, "新原文" + (count - 1));
    assert.equal(host.requests.length, 0);
    if (lines === 1) {
      view.root.findByProps({ title: "编辑原文和语言" }).props.onAction();
      const editor = create(host.editor);
      const dropdown = editor.root.findByProps({ id: "to" });
      rows.push(
        await measure("切换目标语言", 100, (n) => {
          for (let i = 0; i < n; i++) batch(() => dropdown.props.onChange(i % 2 ? "fr" : "en"));
        })
      );
      assert.equal(dropdown.props.value, "fr");
      editor.unmount();
    }
    view.unmount();
  }
  rows.push(
    await measure("短文本启动至展示模拟译文", 50, async (n) => {
      for (let i = 0; i < n; i++) {
        const view = create(React.createElement(Main, { fallbackText: "getSelectedText" }));
        await waitForView(() => view.root.findAllByType("Copy").length);
        view.unmount();
      }
    })
  );
  assert.equal(host.requests.length, 14 * 50);
  return Object.fromEntries(rows);
}

async function main() {
  // 两个版本分别预热，避免前一版的运行影响后一版的即时编译。
  const baseline = process.argv[2];
  if (baseline === "--json") {
    console.log(JSON.stringify(await benchmark(process.argv[3])));
    return;
  }
  const before =
    baseline && JSON.parse(execFileSync(process.execPath, [__filename, "--json", baseline], { encoding: "utf8" }));
  const after = await benchmark(".test-dist");
  console.log("预热 3 轮后取 11 轮单次平均耗时的中位数（微秒），不含真实网络和宿主界面绘制");
  for (const [name, value] of Object.entries(after)) {
    const comparison = before
      ? `${before[name].toFixed(2)} → ${value.toFixed(2)}，${(before[name] / value).toFixed(2)} 倍`
      : value.toFixed(2);
    console.log(name, comparison);
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
