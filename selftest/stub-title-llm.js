// @deepseek-ai/dsh-session-title-llm 的离线桩（镜像 DSH 0.4.0-rc.1 的真实契约）。
//
// 只在 selftest 里生效，绝不进入运行时。0.4 起：
// - resolveSessionTitleLlmConfig() 只接受 maxInputBytes / maxOutputTokens / timeoutMs，
//   出现 provider / model 会以 SESSION_TITLE_INVALID_CONFIG 拒绝；
// - executeSessionTitleLlm() 的 prepared 必须带 bindSessionTitleModel() 返回的 slot，
//   由 slot 负责选模型与推理档位；旧的 selectReasoningEffort 已不在契约里。
// 桩故意复刻这些约束：插件如果退回旧写法，自检会立刻失败。
const CONFIG_KEYS = new Set(['maxInputBytes', 'maxOutputTokens', 'timeoutMs'])
const MAX_TIMER_DELAY_MS = 2147483647

const assertPositiveInteger = (name, value) => {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`session-title-llm: ${name} must be a positive integer`)
}

/** 与真实包同款的严格校验：拒绝未知 key 与非正整数，provider/model 指引到 auxiliary-model-session-title。 */
export const resolveSessionTitleLlmConfig = (config) => {
  if (config === null || typeof config !== 'object') throw new Error('session-title-llm: configuration is required')
  for (const key of Object.keys(config)) {
    if (key === 'provider' || key === 'model') {
      const error = new Error('Move provider and model into config.model in the auxiliary-model-session-title entry.')
      error.code = 'SESSION_TITLE_INVALID_CONFIG'
      throw error
    }
    if (!CONFIG_KEYS.has(key)) throw new Error(`session-title-llm: unknown config key "${key}"`)
  }
  assertPositiveInteger('maxInputBytes', config.maxInputBytes)
  assertPositiveInteger('maxOutputTokens', config.maxOutputTokens)
  assertPositiveInteger('timeoutMs', config.timeoutMs)
  if (config.timeoutMs > MAX_TIMER_DELAY_MS) throw new Error('session-title-llm: timeoutMs must not exceed MAX_TIMER_DELAY_MS')
  return Object.freeze({ ...config })
}

/**
 * 镜像 AuxiliaryModel.bindSlot() 的默认行为：没有 auxiliaryModel 服务时，
 * slot.resolve(primary) 直接使用调用方给的会话当前路由。测试通过
 * ctx.llm.__stubSlotResolve 可模拟“共享辅助模型槽选了别的路由”。
 */
export const bindSessionTitleModel = (ctx, page = 'builtin') => {
  ctx.llm.__stubBindings ??= []
  const slot = {
    async resolve(primary, signal) {
      signal?.throwIfAborted()
      if (typeof ctx.llm.__stubSlotResolve === 'function') return ctx.llm.__stubSlotResolve(primary, signal)
      if (primary === undefined) {
        const error = new Error('Select a primary model or set an auxiliary model.')
        error.code = 'AUXILIARY_MODEL_UNAVAILABLE'
        throw error
      }
      return {
        route: { provider: primary.provider, model: primary.model },
        requestedEffort: 'lowest',
        configure: (controls) => ({ ...controls, reasoningEffort: 'lowest' }),
      }
    },
  }
  ctx.llm.__stubBindings.push({ page, slot })
  return slot
}

/** 真实的 executeSessionTitleLlm 由自检用 ctx.llm.__stubTitleCall 替换掉网络调用。 */
export const executeSessionTitleLlm = async (ctx, config, request, titleProvider, prepared) => {
  request.signal?.throwIfAborted()
  if (!Array.isArray(prepared?.messageSeqs) || prepared.messageSeqs.length === 0) {
    throw new Error('session-title-llm: at least one source message is required')
  }
  // 与真实实现一样直接调用 prepared.slot.resolve()：没有 slot 会抛 TypeError。
  if (typeof prepared.slot?.resolve !== 'function') {
    throw new TypeError("Cannot read properties of undefined (reading 'resolve')")
  }
  if ('selectReasoningEffort' in prepared) {
    throw new Error('stub: selectReasoningEffort 已不在 0.4 的 prepared 契约里，推理档位应由 slot.resolve() 决定')
  }
  const inputBytes = Buffer.byteLength(prepared.input, 'utf8')
  if (inputBytes > config.maxInputBytes) {
    throw new Error(`session-title-llm: input is ${inputBytes} bytes, exceeding maxInputBytes ${config.maxInputBytes}`)
  }
  const selection = await prepared.slot.resolve(request.route, request.signal)
  if (typeof ctx.llm?.__stubTitleCall === 'function') {
    return ctx.llm.__stubTitleCall({ config, request, titleProvider, prepared, selection })
  }
  throw new Error('stub: 离线自检不应真的调用模型')
}
