export function toPointsNumber(value) {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

export function getEffectivePackagePoints(user) {
  if (!user) return 0
  const expiresAt = user.package_points_expires_at || 0
  const now = Date.now()
  const paid = expiresAt > 0 && expiresAt <= now ? 0 : toPointsNumber(user.paid_package_points ?? user.package_points)
  const total = (user.checkin_packages || []).reduce((sum, b) => b.expiresAt > now ? sum + toPointsNumber(b.points) : sum, paid)
  return Math.round(total * 100) / 100
}

// 分配余额已包含套餐批次。仅在展示时拆分，个人套餐的到期日不影响分配批次。
export function getAllocatedPermanentPoints(user) {
  return Math.round((toPointsNumber(user?.subuser_points) - toPointsNumber(user?.subuser_package_points)) * 100) / 100
}

export function getPermanentUserPoints(user) {
  return toPointsNumber(user?.points) + getAllocatedPermanentPoints(user)
}

export function getDisplayedPackagePoints(user) {
  return getEffectivePackagePoints(user) + toPointsNumber(user?.subuser_package_points)
}

export function getTotalUserPoints(user) {
  if (!user) return 0
  return getEffectivePackagePoints(user) + toPointsNumber(user.points) + toPointsNumber(user.subuser_points)
}
