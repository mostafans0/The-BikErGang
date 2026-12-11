# MakeHuman avatar: make a realistic human for the fitting room

You'll need about 45–60 minutes, most of it the first-time install. Neither Blender nor MakeHuman is on this PC yet, so start at step 1.

Where these steps come from: the rig, baking and material steps follow the MPFB documentation. The docs only describe FBX export, so the glTF (.glb) settings in step 6 are my own choice, not documented ones.

---

## 1. Install Blender and MPFB (MakeHuman for Blender)

1. Download **Blender 4.2 LTS or newer** from https://www.blender.org/download/ and install it with the default options.
2. Open Blender and go to **Edit → Preferences → Get Extensions**. Turn on online access if Blender asks, search for **MPFB** and click **Install**.
3. Close Preferences. Press **N** in the 3D viewport. A side panel opens with an **MPFB** tab.
4. **Skins and hair (needed for realism):** MPFB installs with very few assets. In the MPFB tab, find the asset-pack download link (under *Apply assets → Library settings*, or on the makehumancommunity.org asset-pack page). Download the **makehuman_system_assets** pack, plus a skin pack if one is listed separately. Load each zip with MPFB's **Load pack from zip** button.

## 2. Create the human

1. Delete the default cube: click it, then press **X → Delete**.
2. In the MPFB tab, go to **New human → From scratch**. Set **Gender**: male (fully to the male side) and **Detail**: high. Click **Create human**.
3. Under **Model**, set the main sliders. These match real adult proportions (about 7.5–8 heads tall, shoulders about 2 heads wide, legs about half the height):
   - Height: about **178 cm**. MPFB shows the height in the panel.
   - Muscle: **0.55–0.6**. Weight: **0.5**.
   - Proportions: **ideal / 1.0**. This keeps the figure realistic and not stylised.
   - Age: **25–30 years**.
   - Leave the face sliders alone unless you want a specific look.

## 3. Set the material, then add skin, eyes and hair

Set the material type **before** you apply the skin. Otherwise MPFB builds a procedural material that won't export.

1. In **Apply assets → Library settings → Material**, choose **GameEngine** and **untick "material instances"**.
2. **Skin:** pick a **photographic** skin, for example "young caucasian/african/asian male". Avoid the plain "default" skin, because it looks like plastic.
3. **Eyes:** pick any realistic eye texture. Also add **eyebrows** and **eyelashes**.
4. **Hair:** choose something short and close to the head, such as a short or buzz cut. Helmets go over it later, so long hair would get in the way. Pick a **mesh (proxy) hair**, not a particle or "fur" hair. Particle hair doesn't export to glTF.
5. **Teeth and tongue:** add them if offered.
6. Don't add any MakeHuman clothes. The catalog gear covers that.

## 4. Add the rig

1. Go to **Rigging → Add rig** and select **GameEngine**. Use the **without breasts** version: the MPFB docs say it matches Unity's Mecanim 100%.
2. Click **Add standard rig**. Skip the IK and helper options.

## 5. Save the editable version FIRST

**File → Save As →** `C:\Users\Hussein Hashish\Desktop\bikergang-unity\Import\avatar_mh.blend`

(Create the `Import` folder if it doesn't exist.) I need this file **unbaked**. I'll use it to refit the garments, and you'll need it if you want to change the body later.

## 6. Make an export copy and export as .glb

1. In the MPFB tab, go to **Operations → Export copy** and set:
   - Bake modelling shapekeys: **on**
   - Mask modifiers: **Bake**
   - Subdiv modifiers: **Remove**
   - Delete helpers: **on**
   - Then click **Create export copy**. Your original character stays as it is.
2. In the Outliner (top-right), right-click the **export copy's collection** and choose **Select Objects**.
3. Go to **File → Export → glTF 2.0 (.glb/.gltf)** and set:
   - Format: **glTF Binary (.glb)**
   - **Include → Limit to: Selected Objects** ✔
   - **Transform → +Y Up** ✔
   - **Data → Mesh:** Apply Modifiers ✔, UVs ✔, Normals ✔
   - **Data → Material:** Materials = **Export**, Images = **Automatic**
   - **Data → Shape Keys:** off
   - **Data → Armature:** Use Rest Position ✔, Export Deformation Bones Only ✔
   - **Animation:** off, but leave **Skinning** ✔ on
4. Save to `C:\Users\Hussein Hashish\Desktop\bikergang-unity\Import\avatar_mh.glb`

Before you send it, open the .glb with Windows **3D Viewer** (double-click it). You should see a skinned, textured man in an A-pose. If he's white or grey, the skin texture didn't export. Check step 3.1 and export again.

---

## What I do once the files are there

0. **Rebuild the Slim/Regular/Athletic/Broad morphs.** The baked export has no shape keys, so the Build buttons would do nothing on their own. I'll generate chest, waist and hip shape keys from your unbaked `.blend` with headless Blender. This is why step 5 matters.
1. **Swap the avatar.** I load `avatar_mh.glb` into the Unity scene in place of the MB-Lab body, and hook up poses, build morphs and skin-hiding to the new skeleton.
2. **Refit the garments.** Blender is now installed, so I can run it headless from scripts. That lets me fit the existing jacket, pants, gloves and boots to the new body with shrinkwrap, and give them the body's skin weights with a data transfer. I can't do any of this without Blender.
3. **Rebuild WebGL** and check it in the side panel.

Expect the first refit to be close but not perfect. Shoulders, crotch and boot tops usually need a second pass.
