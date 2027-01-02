'use strict'

// Windows hit-tests the entire transparent HWND. Build its region from the
// composited pet frame so the active WebP frame and the speech bubble agree.
function followPetShape(pet){
  let previous,cols,rows
  function refresh(){
    const [width,height]=pet.getContentSize()
    cols=Math.ceil(width/2)
    rows=Math.ceil(height/2)
    previous=null
    pet.webContents.invalidate()
  }
  pet.on('resize',refresh)
  pet.on('show',refresh)
  pet.webContents.beginFrameSubscription(false,frame=>{
    if(pet.isDestroyed()||frame.isEmpty()||!pet.isVisible())return
    // Each sample covers a 2x2 DIP square, regardless of monitor scale.
    const pixels=frame.resize({width:cols,height:rows,quality:'good'}).toBitmap()
    const mask=Buffer.alloc(cols*rows)
    for(let i=0;i<mask.length;i++)mask[i]=pixels[4*i+3]>4?1:0
    if(previous?.equals(mask))return
    const rects=[]
    for(let y=0;y<rows;y++){
      let x=0
      while(x<cols){
        if(!mask[y*cols+x]){x++;continue}
        const left=x
        while(x<cols&&mask[y*cols+x])x++
        rects.push({x:left*2,y:y*2,width:(x-left)*2,height:2})
      }
    }
    // Empty regions reset the native shape to a solid rectangle.
    if(rects.length){
      pet.setShape(rects)
      previous=mask
    }
  })
  refresh()
}

module.exports={followPetShape}
