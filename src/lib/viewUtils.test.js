import { describe, it, expect } from 'vitest'
import { stageNoOfView, topicKeyOfView } from './viewUtils'

describe('stageNoOfView', () => {
  it('从 stage: 视图中解析出阶段编号', () => {
    expect(stageNoOfView('stage:00')).toBe('00')
    expect(stageNoOfView('stage:07')).toBe('07')
    expect(stageNoOfView('stage:09')).toBe('09')
  })

  it('从 topic: 视图中也能解析出所属阶段编号（这是修复的核心 bug）', () => {
    // 之前的 bug：只识别 stage: 前缀，进入 topic 页面后 stage 节点丢失高亮
    expect(stageNoOfView('topic:00:01')).toBe('00')
    expect(stageNoOfView('topic:03:02')).toBe('03')
  })

  it('从 article: 视图中也能解析出所属阶段编号', () => {
    expect(stageNoOfView('article:00:01:0')).toBe('00')
    expect(stageNoOfView('article:05:03:2')).toBe('05')
  })

  it('对非阶段视图返回 null（自定义节点、总览等）', () => {
    expect(stageNoOfView('node:some-uuid')).toBeNull()
    expect(stageNoOfView('overview')).toBeNull()
    expect(stageNoOfView('pending')).toBeNull()
    expect(stageNoOfView('recent')).toBeNull()
  })

  it('对空值/undefined/null 返回 null', () => {
    expect(stageNoOfView(null)).toBeNull()
    expect(stageNoOfView(undefined)).toBeNull()
    expect(stageNoOfView('')).toBeNull()
  })
})

describe('topicKeyOfView', () => {
  it('从 topic: 视图中解析出 stage:topic 组合 key', () => {
    expect(topicKeyOfView('topic:00:01')).toBe('00:01')
    expect(topicKeyOfView('topic:03:02')).toBe('03:02')
  })

  it('从 article: 视图中也能解析出所属专题 key（用于文章页时高亮父专题）', () => {
    expect(topicKeyOfView('article:00:01:0')).toBe('00:01')
    expect(topicKeyOfView('article:05:03:2')).toBe('05:03')
  })

  it('对 stage 视图返回 null（阶段页没有具体专题高亮）', () => {
    expect(topicKeyOfView('stage:00')).toBeNull()
    expect(topicKeyOfView('stage:05')).toBeNull()
  })

  it('对非 topic/article 视图返回 null', () => {
    expect(topicKeyOfView('overview')).toBeNull()
    expect(topicKeyOfView('node:xxx')).toBeNull()
    expect(topicKeyOfView('recent')).toBeNull()
  })

  it('对空值/undefined/null 返回 null', () => {
    expect(topicKeyOfView(null)).toBeNull()
    expect(topicKeyOfView(undefined)).toBeNull()
    expect(topicKeyOfView('')).toBeNull()
  })
})

describe('高亮联动场景', () => {
  it('进入文章页时，阶段节点和所属专题都应该被识别', () => {
    // 模拟用户从专题 → 文章 的完整跳转路径
    const view = 'article:00:01:0'
    expect(stageNoOfView(view)).toBe('00') // stage:00 节点应高亮
    expect(topicKeyOfView(view)).toBe('00:01') // 00:01 子项应高亮
  })

  it('进入阶段页时，只有阶段节点高亮，专题不高亮', () => {
    const view = 'stage:00'
    expect(stageNoOfView(view)).toBe('00')
    expect(topicKeyOfView(view)).toBeNull()
  })

  it('回到总览时，所有高亮都清除', () => {
    const view = 'overview'
    expect(stageNoOfView(view)).toBeNull()
    expect(topicKeyOfView(view)).toBeNull()
  })
})
