import { test , expect } from '@playwright/test';

test("TC_001_pop up", async({ page })=>{
	
	await page.goto("https://vinothqaacademy.com/alert-and-popup/")
	await page.waitForLoadState("load");

	await page.on("dialog", async dialog=>{
	
        if ( dialog.type() === "prompt") {
            await dialog.accept("Robin");
        }else{
            await dialog.accept()
        }

    console.log("Dialog Type:", await dialog.type());
    console.log("Dialog Message:", await dialog.message());
    console.log("Default Value:",await dialog.defaultValue());

    })
     await page.locator(".elementor-column.elementor-col-33.elementor-top-column.elementor-element.elementor-element-d0c9145 [name='promptalertbox1234']").click()
	await page.locator(".elementor-column.elementor-col-33.elementor-top-column.elementor-element.elementor-element-fc8696a [name='alertbox']").click();
    await page.locator(".elementor-column.elementor-col-33.elementor-top-column.elementor-element.elementor-element-01aedcf [name='confirmalertbox']").click()
    page.close()
})