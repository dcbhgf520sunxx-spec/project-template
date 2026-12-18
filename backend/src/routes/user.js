const express = require('express')
const router = express.Router()
const ctrl = require('../controllers/userController')

// 非数字路径不是用户 ID，避免已移除的接口落入详情或写入路由。
router.param('id', (req, res, next, id) => {
  if (!/^[1-9]\d*$/.test(id)) {
    return res.status(404).json({ code: 404, message: '用户不存在', data: null })
  }
  next()
})

router.get('/', ctrl.list)
router.get('/check-phone', ctrl.checkPhone)
router.get('/check-employee-no', ctrl.checkEmployeeNo)
router.put('/:id/status', ctrl.toggleStatus)
router.put('/:id/reset-password', ctrl.resetPassword)
router.get('/:id', ctrl.getById)
router.post('/', ctrl.create)
router.put('/:id', ctrl.update)
router.delete('/:id', ctrl.remove)

module.exports = router
