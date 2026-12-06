// 班级管理入口只给机构主账号和老师；学生（子用户）与普通用户都不显示。
export function canOpenEduConsole(user) {
  return Boolean(user && !user.is_subuser && ['owner', 'teacher'].includes(user.edu?.role))
}
