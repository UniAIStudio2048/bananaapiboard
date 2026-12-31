export function scenePrompts(scene, edits) {
  const values = Object.fromEntries(scene.variables.map(({ key, value }) => [key, edits[key]?.trim() || value]))
  return [scene.promptTemplate, scene.motionPromptTemplate].map(s => s.replace(/{{(\w+)}}/g, (_, key) => values[key]))
}

// Always create a new personal workflow. A reference is connected only after the still is generated.
export function sceneWorkflow(scene, prompts) {
  const nodes = ['image-input', 'video-input'].map((type, i) => ({
    id: crypto.randomUUID(), type, position: { x: 100 + i * 530, y: 120 },
    data: { nodeRole: 'generator', status: 'idle', prompt: prompts[i], sourceImages: [] }
  }))
  const [source, target] = nodes.map(node => node.id)
  return {
    name: scene.title, spaceType: 'personal', uploadToCloud: false, nodes,
    edges: [{ id: 'e-' + source + '-' + target, source, target, sourceHandle: 'output', targetHandle: 'input' }],
    viewport: { x: 0, y: 0, zoom: 0.8 }
  }
}

export function publicPrices(config, packages) {
  const rate = Number(config?.exchange_rate_points_per_currency)
  if (config?.currency_unit !== 'USD' || !Number.isFinite(rate) || rate <= 0 || !Array.isArray(packages)) return null
  const plans = packages.filter(p => p?.enabled === true && [p.duration_days, p.price, p.points].every(n => Number.isSafeInteger(n) && n > 0))
    .map(p => ({ days: p.duration_days, credits: p.points, amount: '$' + (p.price / 100).toFixed(2) }))
  return { rate, plans }
}
