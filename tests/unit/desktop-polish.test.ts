import {it,expect} from 'vitest'
import {initialWindowBounds} from '../../src/main/window-bounds'
it('centers 1850 by 1000 DIP within a large work area',()=>{
 expect(initialWindowBounds({x:0,y:0,width:1920,height:1040})).toEqual({x:35,y:20,width:1850,height:1000})
})
it('clamps both dimensions to small and offset work areas',()=>{
 expect(initialWindowBounds({x:-1280,y:50,width:1280,height:700})).toEqual({x:-1280,y:50,width:1280,height:700})
})
