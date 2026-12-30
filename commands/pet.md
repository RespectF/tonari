---
description: 叫出或收起桌宠
argument-hint: "[start|stop|status|rebuild]"
allowed-tools: Bash("${CLAUDE_PLUGIN_ROOT}/scripts/pet.sh":*), Bash(${CLAUDE_PLUGIN_ROOT}/scripts/pet.sh:*)
---

运行 `"${CLAUDE_PLUGIN_ROOT}/scripts/pet.sh" <动作>`，动作取自参数「$ARGUMENTS」，只能是 start、stop、status、rebuild 之一；参数为空时用 start。首次编译可能要一分钟。然后用一句话告诉用户结果，失败时贴出报错。
