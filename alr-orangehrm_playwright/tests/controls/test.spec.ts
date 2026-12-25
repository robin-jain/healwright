import { test , expect } from '@playwright/test'

test("TC_001", async({ page})=>{
	
await page.goto("https://vinothqaacademy.com/webtable/");

await page.waitForLoadState("load");
// await page.w
await page.locator("#details #nameInput").fill("MANI");
await page.locator("#details #roleInput").fill("TTL");
await page.locator("#details #emailInput").fill("MANI@gmail.com");
await page.locator("#details #locationInput").fill("Edinburgh");
await page.locator("#details+#addBtn").click();


const cells =await page.locator("#myTable tr td");

const cellCount =await page.locator("#myTable tr td").count();

for (let i=0; i< cellCount; i++){
	
	cells.nth(i);

	console.log((await cells.nth(i).innerText()).trim());
    // if ((await cells.nth(i).innerText()).trim()==="John Doe"){
        const checkbx=await cells.nth(i).locator("[type='checkbox']") 
        
        if (await checkbx.count()>0){
            checkbx.check();

        }
        // await cells.nth(i - 1).locator("input[type='checkbox']").check();
        await page.waitForTimeout(2000);
    // }
}
})