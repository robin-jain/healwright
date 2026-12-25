import { test , expect} from '@playwright/test'

test( "TC001_frames", async ({ page })=>{
	await page.goto("https://vinothqaacademy.com/iframe/");
	await page.waitForLoadState("load");

	const frames = page.frames();
    const iCount =await frames.length
	for (let i=0 ; i<iCount;i++){
		const frame =await frames[i].locator(".elementor-widget-html #nameInput")
			if (await frame.count()> 0 ){
				await frame.fill("test"); 
                console.log("This is done") 
                return ;   
			}

	}
	
    for ( const fr of frames){
           const lc=await fr.locator("");     
        if (await lc.count()>0){
                  lc.fill("test")  
                   return; 
            }

    }

})